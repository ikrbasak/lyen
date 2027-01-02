import { createHash } from 'node:crypto';
import type { Logger, Store } from '@lyen/core';
import { grade } from '#src/grade';
import type { Grade } from '#src/grade';
import type { About, Scorer } from '#src/scorer';

const cfg = {
  limit: 5,
  // Runs that wait to be scored. More are skipped, so that a slow judge cannot fill the memory.
  queue: 1000,
  timeout: 60_000,
  // 30 days.
  keep: 2_592_000_000,
  page: 50,
  batch: 500,
  // Old entries removed each time one is written.
  old: 10,
  // Times count back from the year 2286, and always have 13 digits.
  end: 9_999_999_999_999,
  digits: 13,
  range: 4_294_967_296,
} as const;

type AnyScorer = Scorer<never>;

/** What the scorers read together. */
type Sample<TScorer extends AnyScorer> = TScorer['score'] extends (sample: infer TSample) => unknown
  ? Omit<TSample, 'signal'>
  : never;

/** What {@link createMonitor} takes. */
export type MonitorOptions<TScorer extends AnyScorer> = {
  /** They run after the answer was given, so only judges cost something. */
  readonly scorers: readonly TScorer[];
  /** Where the scores are kept. Usually the store of the app. */
  readonly store: Store;
  readonly log: Logger;
  /** The share of runs to score, from 0 to 1. All by default. */
  readonly share?: number;
  /** How many runs are scored at once. 5 by default. */
  readonly limit?: number;
  /** Milliseconds for which scores are kept. 30 days by default. */
  readonly keep?: number;
  /** Whether the input and the result are kept too, to see why a score is low. True by default. */
  readonly samples?: boolean;
} & About;

/** A live run with its scores. */
export type Scored<TId extends string = string> = {
  /** The id of the run. */
  readonly run: string;
  /** When it was scored, in milliseconds since 1970. */
  readonly time: number;
  /** Without those of scorers that failed. */
  readonly scores: Readonly<Partial<Record<TId, Grade>>>;
  readonly input?: unknown;
  readonly data?: unknown;
};

/** The average of one scorer. */
export type Average = { readonly score: number; readonly count: number };

/**
 * Scores real runs of an app. Returned by {@link createMonitor}.
 *
 * @example
 * ```ts
 * const { polite } = await quality.average({ since: Date.now() - 86_400_000 });
 * ```
 */
export type Monitor<TScorer extends AnyScorer> = {
  /** Scores a finished run in the background. Pass it to `app.watch`. */
  readonly add: (run: { readonly id: string } & Sample<TScorer>) => void;
  /** Lists the scored runs, newest first. 50 by default. To get the next ones, pass the last as `after`. */
  readonly list: (opts?: {
    readonly first?: number;
    readonly after?: Pick<Scored, 'run' | 'time'> | undefined;
  }) => Promise<readonly Scored<TScorer['id']>[]>;
  /** Reads the newest scores of one run. Resolves to `undefined` if it was not scored. */
  readonly get: (run: string) => Promise<Scored<TScorer['id']> | undefined>;
  /** The averages since a time in milliseconds since 1970, or of all that is kept. Leaves out scorers without a score. */
  readonly average: (opts?: {
    readonly since?: number;
  }) => Promise<Readonly<Partial<Record<TScorer['id'], Average>>>>;
  /** Resolves once nothing waits to be scored. Call it before the process ends. */
  readonly idle: () => Promise<void>;
} & About;

type Run = { readonly id: string; readonly input?: unknown; readonly data?: unknown };

type LooseOptions = {
  readonly scorers: readonly Scorer<Run>[];
} & Omit<MonitorOptions<AnyScorer>, 'scorers'>;

function isscored(value: unknown): value is Scored {
  return typeof value === 'object' && value !== null && 'run' in value && 'scores' in value;
}

// By its id, so that every process decides the same about a run.
function chosen(id: string, share: number): boolean {
  return createHash('sha256').update(id).digest().readUInt32BE() / cfg.range < share;
}

function averages(list: readonly Scored[]): Readonly<Record<string, Average>> {
  const sums = new Map<string, Average>();
  for (const { scores } of list) {
    for (const [id, item] of Object.entries(scores)) {
      const { score, count } = sums.get(id) ?? { score: 0, count: 0 };
      sums.set(id, { score: score + (item?.score ?? 0), count: count + 1 });
    }
  }
  return Object.fromEntries(
    [...sums].map(([id, { score, count }]) => [id, { score: score / count, count }]),
  );
}

type Entry = { readonly key: string; readonly value: unknown };

// Keys sort by time, the newest first.
function shelf(
  store: Store,
  id: string,
): {
  readonly put: (item: Scored) => Promise<void>;
  readonly page: (
    first: number,
    after?: Pick<Scored, 'run' | 'time'>,
  ) => Promise<readonly Scored[]>;
  readonly get: (run: string) => Promise<Scored | undefined>;
  readonly clean: (before: number) => Promise<void>;
} {
  // Where the scores of a run are, because their keys begin with a time.
  const index = `scored/${encodeURIComponent(id)}/`;
  const prefix = `score/${encodeURIComponent(id)}/`;

  function key({ run, time }: Pick<Scored, 'run' | 'time'>): string {
    const back = String(cfg.end - time).padStart(cfg.digits, '0');
    return `${prefix}${back}/${encodeURIComponent(run)}`;
  }

  async function remove({ key: old, value }: Entry): Promise<void> {
    await store.delete(old);
    const at = isscored(value) ? index + encodeURIComponent(value.run) : undefined;
    // A run that was scored again has newer scores.
    if (at !== undefined && (await store.get(at)) === old) {
      await store.delete(at);
    }
  }

  return {
    put: async (item): Promise<void> => {
      await store.set(key(item), item);
      await store.set(index + encodeURIComponent(item.run), key(item));
    },
    get: async (run): Promise<Scored | undefined> => {
      const at = await store.get(index + encodeURIComponent(run));
      const value = typeof at === 'string' ? await store.get(at) : undefined;
      return isscored(value) ? value : undefined;
    },
    page: async (first, after): Promise<readonly Scored[]> => {
      const entries = await store.list(prefix, { first, ...(after && { after: key(after) }) });
      return entries.map(({ value }) => value).filter((value) => isscored(value));
    },
    clean: async (before): Promise<void> => {
      const last = await store.list(prefix, { last: cfg.old });
      const gone = last.filter(({ value }) => isscored(value) && value.time < before);
      await Promise.all(gone.map(async (entry) => remove(entry)));
    },
  };
}

// Does some jobs at once, and the others in turn.
function line(limit: number): {
  readonly push: (work: () => Promise<void>) => boolean;
  readonly idle: () => Promise<void>;
} {
  const waiting: (() => Promise<void>)[] = [];
  const active = new Set<Promise<void>>();

  async function worker(): Promise<void> {
    for (let work = waiting.shift(); work; work = waiting.shift()) {
      await work();
    }
  }

  async function start(): Promise<void> {
    const own = worker();
    active.add(own);
    await own;
    active.delete(own);
  }

  return {
    push: (work): boolean => {
      if (waiting.length >= cfg.queue) {
        return false;
      }
      waiting.push(work);
      if (active.size < limit) {
        void start();
      }
      return true;
    },
    idle: async (): Promise<void> => {
      while (active.size > 0) {
        await Promise.all(active);
      }
    },
  };
}

/**
 * Scores a share of the real runs of an app, so that you notice when answers
 * get worse. Nobody waits for it: a scorer that fails or takes longer than a
 * minute is logged and left out. If more than 1000 runs wait, further ones are
 * skipped and that is logged. Throws if two scorers share an id.
 *
 * Real runs have no `expected` answer, so a scorer that needs one does not fit
 * `app.watch`, which is a compile error.
 *
 * @param opts - The scorers, and which runs to score.
 * @returns The monitor, with its scores.
 *
 * @example
 * ```ts
 * const quality = createMonitor({
 *   id: "quality",
 *   name: "Quality",
 *   description: "How good the answers of the chat are",
 *   scorers: [relevant(model)],
 *   share: 0.1,
 *   store,
 *   log,
 * });
 * app.watch("chat", quality.add);
 * ```
 */
// Two signatures, because the compiler cannot join what all scorers read.
export function createMonitor<TScorer extends AnyScorer>(
  opts: MonitorOptions<TScorer>,
): Monitor<TScorer>;
export function createMonitor(opts: LooseOptions): Monitor<Scorer<Run>> {
  const { id: self, name, description, scorers, store } = opts;
  const { share = 1, limit = cfg.limit, keep = cfg.keep, samples = true } = opts;
  if (new Set(scorers.map(({ id }) => id)).size < scorers.length) {
    throw new Error('Two scorers have the same id');
  }
  const log = opts.log.child({ monitor: self });
  const saved = shelf(store, self);
  const jobs = line(limit);

  async function score(run: Run): Promise<void> {
    const signal = AbortSignal.timeout(cfg.timeout);
    const marks = await Promise.all(
      scorers.map(async (scorer) => {
        try {
          return [[scorer.id, grade(await scorer.score({ ...run, signal }))] as const];
        } catch (error) {
          log.warn({ run: run.id, scorer: scorer.id, err: error }, 'A scorer failed');
          return [];
        }
      }),
    );
    const scores = Object.fromEntries(marks.flat());
    const time = Date.now();
    const { id, input, data } = run;
    try {
      await saved.put({ run: id, time, scores, ...(samples && { input, data }) });
      await saved.clean(time - keep);
    } catch (error) {
      log.error({ run: id, err: error }, 'Scores could not be saved');
    }
  }

  const res: Monitor<Scorer<Run>> = {
    id: self,
    name,
    description,
    add: (run) => {
      if (chosen(run.id, share) && !jobs.push(async () => score(run))) {
        log.warn({ run: run.id }, 'Too many runs wait to be scored, skipped one');
      }
    },
    list: async ({ first = cfg.page, after } = {}) => saved.page(first, after),
    get: saved.get,
    average: async ({ since = 0 } = {}) => {
      const all: Scored[] = [];
      let page = await saved.page(cfg.batch);
      while (page.length > 0) {
        const fresh = page.filter(({ time }) => time >= since);
        all.push(...fresh);
        page = fresh.length < cfg.batch ? [] : await saved.page(cfg.batch, fresh.at(-1));
      }
      return averages(all);
    },
    idle: jobs.idle,
  };
  return res;
}

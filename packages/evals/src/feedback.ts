import type { Aged, Rated, Schema, Store, Tracer } from '@lyen/core';
import { grade } from '#src/grade';
import { idof, inbox } from '#src/inbox';
import type { Saved, Spot } from '#src/inbox';
import type { About } from '#src/scorer';

const cfg = { page: 50, batch: 100 } as const;

/** What {@link createFeedback} takes. */
export type FeedbackOptions<TAsked, TInput, TSaid, TData> = {
  /** Where it is kept. Usually the store of the app. */
  readonly store: Store;
  /** What the run was asked. Without it, feedback has no `input`. */
  readonly input?: Schema<TAsked, TInput>;
  /** What a right answer looks like. Without it, feedback has no `data` and no `correction`. */
  readonly data?: Schema<TSaid, TData>;
  /** Hears of all feedback, such as `otel()`. Usually the one of the app. */
  readonly trace?: Tracer;
} & About;

/** What a user says about a run. It needs a `score`, a `comment` or a `correction`. */
export type FeedbackInput<TAsked = never, TSaid = never> = {
  /** The id of the run. */
  readonly run: string;
  /** The id of one answer, if a run has several. */
  readonly message?: string;
  /** From 0 to 1. For thumbs, true is 1 and false is 0. */
  readonly score?: boolean | number;
  readonly comment?: string;
  /** What the answer should have been. */
  readonly correction?: TSaid;
  /** Who says it. The next feedback of the same person on the same answer replaces this one. */
  readonly by?: string;
  /** What the run was asked, because a finished run is not kept. */
  readonly input?: TAsked;
  /** What the run answered. */
  readonly data?: TSaid;
};

/** Feedback that was saved. */
export type Feedback<TInput = never, TData = never> = {
  readonly id: string;
  /** When it was given, in milliseconds since 1970. */
  readonly time: number;
  readonly score?: number;
} & Omit<FeedbackInput<TInput, TData>, 'score'>;

/** Which feedback to read. All conditions must be true. */
export type FeedbackFilter = {
  readonly run?: string;
  readonly by?: string;
  /** Only with a score lower than this. */
  readonly below?: number;
  /** Only from this time on, in milliseconds since 1970. */
  readonly since?: number;
  /** How many. 50 by default. */
  readonly first?: number;
  /** The last one of the page before. */
  readonly after?: Pick<Feedback, 'id' | 'time'> | undefined;
};

/**
 * What users say about the answers of an app. Returned by {@link createFeedback}.
 *
 * @example
 * ```ts
 * const poor = await feedback.list({ below: 0.5, since: Date.now() - 86_400_000 });
 * ```
 */
export type FeedbackBox<TAsked = never, TInput = never, TSaid = never, TData = never> = {
  /** Saves feedback. Rejects if it is empty, or if a schema does not accept it. */
  readonly add: (item: FeedbackInput<TAsked, TSaid>) => Promise<Feedback<TInput, TData>>;
  /** Lists it, newest first. */
  readonly list: (opts?: FeedbackFilter) => Promise<readonly Feedback<TInput, TData>[]>;
  readonly get: (id: string) => Promise<Feedback<TInput, TData> | undefined>;
  readonly delete: (id: string) => Promise<void>;
  /** Removes what is older than `age`. Returns how many. */
  readonly prune: (opts: Aged) => Promise<number>;
} & About;

// Newest first, and in the order of the store for the same time.
function order(one: Spot, two: Spot): number {
  return two.time - one.time || (one.id < two.id ? -1 : 1);
}

async function* sorted(
  list: Promise<readonly Saved[]>,
  after: Spot | undefined,
): AsyncGenerator<Saved> {
  const all = await list;
  yield* all
    .toSorted((one, two) => order(one, two))
    .filter((item) => !after || order(after, item) < 0);
}

function fits({ by, score }: Saved, filter: FeedbackFilter): boolean {
  const { below = Infinity } = filter;
  const low = filter.below === undefined || (score !== undefined && score < below);
  return low && (filter.by === undefined || filter.by === by);
}

// Checks one field when it is written and when it is read.
async function check<TIn, TOut>(
  schema: Schema<TIn, TOut> | undefined,
  value: unknown,
  key: string,
): Promise<TOut> {
  if (!schema) {
    throw new Error(`There is no schema for the ${key} of feedback`);
  }
  const res = await schema['~standard'].validate(value);
  if (res.issues) {
    const why = res.issues.map(({ message }) => message).join(', ');
    throw new Error(`The ${key} of feedback is invalid: ${why}`);
  }
  return res.value;
}

function rated(name: string, { run, message, score, comment, by }: Saved): Rated {
  return {
    name,
    run,
    ...(message !== undefined && { message }),
    ...(score !== undefined && { score }),
    ...(comment !== undefined && { comment }),
    ...(by !== undefined && { by }),
  };
}

/**
 * Keeps what users say about the answers of an app: a rating, a comment, or
 * what the answer should have been. Corrected answers make good cases for a
 * dataset.
 *
 * It does not check who asks. Before you save feedback, make sure that the run
 * belongs to the caller.
 *
 * @param opts - Where it is kept, and what inputs and answers look like.
 * @returns The feedback.
 *
 * @example
 * ```ts
 * const feedback = createFeedback({
 *   id: "answers",
 *   name: "Answers",
 *   description: "What users say about the chat",
 *   store,
 *   input: z.string(),
 *   data: z.string(),
 * });
 * await feedback.add({ run: id, score: false, input: "Spain", correction: "Madrid", by: user });
 * const poor = await feedback.list({ below: 0.5 });
 * ```
 */
export function createFeedback<TAsked = never, TInput = never, TSaid = never, TData = never>(
  opts: FeedbackOptions<TAsked, TInput, TSaid, TData>,
): FeedbackBox<TAsked, TInput, TSaid, TData> {
  const { id: self, name, description, store, trace } = opts;
  const saved = inbox(store, self);

  async function read(item: Saved): Promise<Feedback<TInput, TData>> {
    const { input, data, correction, ...rest } = item;
    return {
      ...rest,
      ...(input !== undefined && { input: await check(opts.input, input, 'input') }),
      ...(data !== undefined && { data: await check(opts.data, data, 'data') }),
      ...(correction !== undefined && {
        correction: await check(opts.data, correction, 'correction'),
      }),
    };
  }

  const res: FeedbackBox<TAsked, TInput, TSaid, TData> = {
    id: self,
    name,
    description,
    add: async ({ score: mark, ...given }) => {
      if ((mark ?? given.comment ?? given.correction) === undefined) {
        throw new Error('Feedback needs a score, a comment or a correction');
      }
      const score = mark === undefined ? {} : { score: grade(mark).score };
      const item = { ...given, ...score, id: idof(given), time: Date.now() };
      const out = await read(item);
      await saved.put(item);
      trace?.rate?.(rated(self, item));
      return out;
    },
    list: async (filter = {}) => {
      const { run, since = 0, first = cfg.page, after } = filter;
      const all =
        run === undefined
          ? saved.newest({ batch: cfg.batch, after })
          : sorted(saved.of(run), after);
      const found: Saved[] = [];
      for await (const item of all) {
        if (item.time < since || found.length >= first) {
          break;
        }
        if (fits(item, filter)) {
          found.push(item);
        }
      }
      return Promise.all(found.map(async (item) => read(item)));
    },
    get: async (id) => {
      const item = await saved.get(id);
      return item && read(item);
    },
    delete: async (id) => saved.drop(id),
    prune: async ({ age, batch = cfg.batch, signal }) => {
      if (!Number.isFinite(age) || age < 0) {
        throw new Error(`An age is a number of milliseconds from 0 on, not ${age}`);
      }
      return saved.clean(Date.now() - age, { batch, signal });
    },
  };
  return res;
}

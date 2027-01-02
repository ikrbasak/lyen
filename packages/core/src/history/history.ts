import { createRecorder } from '#src/history/recorder';
import type { Recorder } from '#src/history/recorder';
import { plain } from '#src/history/tidy';
import { total } from '#src/history/shelf';
import type {
  Archive,
  PastContent,
  PastCount,
  PastOwner,
  PastPage,
  PastRun,
  PastSplit,
  PastStep,
  PastTotals,
  PastUsage,
  PastWhere,
} from '#src/service/archive';
import type { Logger } from '#src/service/log';
import { before } from '#src/service/pages';
import type { Aged } from '#src/service/pages';

const cfg = {
  // 30 days.
  keep: 2_592_000_000,
  first: 50,
  batch: 1000,
  rows: 1000,
} as const;

/** What {@link createHistory} takes. */
export type HistoryOptions = {
  /**
   * Where to keep it, such as the `archive` of `@lyen/postgres` or `@lyen/sqlite`. It can be in the
   * database of the `store`, or in another one.
   */
  readonly archive: Archive;
  /** Hears when something could not be saved. That never fails a run. */
  readonly log: Logger;
  /** Milliseconds after the last change for which a run is kept. 30 days by default. `Infinity` keeps all. */
  readonly keep?: number;
  /**
   * Keeps what runs, tools and models got and returned. Off by default, because that can be personal
   * data. A function changes every text in it first, and the texts of errors.
   */
  readonly content?: boolean | ((text: string) => string);
};

/** A run with all its steps. */
export type PastDetails = PastRun &
  PastContent & { readonly usage: PastUsage; readonly steps: readonly PastStep[] };

/**
 * All runs of an app, also those that have ended. Returned by {@link createHistory}.
 * It does not know who asks: give it the `user` from your own session.
 *
 * @example
 * ```ts
 * const failed = await history.list({ name: "chat", status: "failed", first: 20 });
 * ```
 */
export type History = {
  /** Finds runs, the one that began last first. 50 by default. To get the next ones, pass the last as `after`. */
  readonly list: (
    page?: Partial<PastPage>,
  ) => Promise<readonly (PastRun & { readonly usage: PastUsage })[]>;
  /** Counts runs by their status. */
  readonly count: (where?: PastWhere) => Promise<PastCount>;
  /**
   * Adds up runs, or the calls in them, for charts and lists of what costs the most. The earliest
   * time comes first, then the largest count. At most `first` rows, 1000 by default.
   *
   * @example
   * ```ts
   * const days = await history.totals({ every: 86_400_000, since: Date.now() - 30 * 86_400_000 });
   * const models = await history.totals({ by: "model", name: "chat" });
   * ```
   */
  readonly totals: (
    split?: PastSplit & { readonly first?: number },
  ) => Promise<readonly PastTotals[]>;
  /** Reads a run with its steps, in the order in which they began. Resolves to `undefined` if there is none. */
  readonly get: (id: string) => Promise<PastDetails | undefined>;
  /** Removes a run, or all runs of a person or a conversation. */
  readonly delete: (owner: PastOwner) => Promise<void>;
  /** Removes runs that have not changed for `age` milliseconds. Returns how many. The app does it by itself after `keep`. */
  readonly prune: (opts: Pick<Aged, 'age' | 'signal'>) => Promise<number>;
  /** Rejects if the archive cannot be reached. */
  readonly check: () => Promise<void>;
  /** What `start` writes to. */
  readonly recorder: Recorder;
};

/**
 * Remembers every run of an app with its steps: what was called, by whom, how
 * long it took, what it cost and how it ended. Pass it to `start`, and read it
 * in any process that has the same archive, for example for a page of your own.
 *
 * A run does not fail if it cannot be saved. Runs that the process leaves behind
 * when it crashes stay `running` until they go on.
 *
 * @param opts - Where to keep it, for how long, and how much of it.
 * @returns The history.
 *
 * @example
 * ```ts
 * const history = createHistory({ archive: db.archive, log });
 * const app = start({ agents: { chat }, store: db.store, history, log });
 *
 * const [newest] = await history.list({ user: "ada" });
 * const details = newest && (await history.get(newest.id));
 * ```
 */
export function createHistory(opts: HistoryOptions): History {
  const { archive, log, keep = cfg.keep, content = false } = opts;
  if (keep !== Infinity) {
    // Throws if it is no age.
    before(keep);
  }
  const all = content === true ? plain : undefined;
  const clean = typeof content === 'function' ? content : all;
  const history: History = {
    list: async (page = {}) => archive.list({ first: cfg.first, ...page }),
    count: async (where = {}) => archive.count(where),
    totals: async (split = {}) => {
      const { every = 1 } = split;
      if (!Number.isInteger(every) || every < 1) {
        throw new Error(`\`every\` is a whole number of milliseconds, not ${every}`);
      }
      return archive.totals({ first: cfg.rows, ...split });
    },
    get: async (id) => {
      const found = await archive.get(id);
      return found && { ...found.run, usage: total(found.steps), steps: found.steps };
    },
    delete: async (owner) => archive.delete(owner),
    prune: async ({ age, signal }) => {
      const old = before(age);
      let count = 0;
      for (let more = true; more;) {
        signal?.throwIfAborted();
        const gone = await archive.prune({ before: old, first: cfg.batch });
        count += gone;
        more = gone === cfg.batch;
      }
      return count;
    },
    check: async () => archive.check?.(),
    recorder: createRecorder({ archive, log, keep, clean }),
  };
  return history;
}

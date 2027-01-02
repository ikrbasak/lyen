import type { Status } from '#src/run/record';
import type { Tags } from '#src/service/trace';
import type { WorkKind } from '#src/workload';

/** How a run in the history is doing. `done` has returned. */
export type PastStatus = Status | 'done';

/** What models used, and what it cost, if they have a price. */
export type PastUsage = { readonly input: number; readonly output: number; readonly cost?: number };

/** A run in the history. */
export type PastRun = {
  readonly id: string;
  /** The name that `app.run` takes. */
  readonly name: string;
  readonly kind: WorkKind;
  readonly status: PastStatus;
  /** When it was first seen, in milliseconds since 1970. */
  readonly began: number;
  /** When its status last changed. */
  readonly time: number;
  /** The person and the conversation, if it is the run of an agent that got them. */
  readonly user?: string;
  readonly thread?: string;
  readonly tags?: Tags;
  /** Why it failed, or was declined. */
  readonly error?: string;
};

/** What a run got, asks and returned. Only kept if the history has `content`. */
export type PastContent = {
  readonly input?: unknown;
  readonly question?: unknown;
  readonly data?: unknown;
};

/** One call of a tool, an agent, a workflow or a model in a run. A call that went on after a pause is there again. */
export type PastStep = {
  readonly id: string;
  readonly run: string;
  /** The id of the step that made this call. */
  readonly parent?: string;
  /** The id of the tool, agent or model. */
  readonly name: string;
  readonly kind: 'tool' | 'agent' | 'model';
  readonly status: 'done' | 'failed' | 'paused';
  readonly began: number;
  /** When it ended. */
  readonly time: number;
  /** Only for a model. */
  readonly usage?: PastUsage;
  readonly error?: string;
} & Omit<PastContent, 'question'>;

/** Which runs of the history to find. All that is given must fit. */
export type PastWhere = {
  readonly name?: string;
  /** One status, or any of several. */
  readonly status?: PastStatus | readonly PastStatus[];
  readonly user?: string;
  readonly thread?: string;
  /** Only runs with all of these. */
  readonly tags?: Tags;
  /** Only runs that began at this time or later, in milliseconds since 1970. */
  readonly since?: number;
  /** Only runs that began before this time. */
  readonly until?: number;
};

/** Whose runs to remove. */
export type PastOwner =
  | { readonly id: string }
  | { readonly user: string }
  | { readonly thread: string };

/** How many runs have each status. One that no run has is missing. */
export type PastCount = Readonly<Partial<Record<PastStatus, number>>>;

/** What to add up. */
export type PastSplit = PastWhere & {
  /**
   * One row for each of these. With `agent`, `tool` or `model`, the calls in the runs are counted,
   * also those deep inside, and not the runs.
   */
  readonly by?: 'name' | 'user' | 'agent' | 'tool' | 'model';
  /** One row for each such time, such as 3_600_000 for an hour. Days begin at midnight in UTC. */
  readonly every?: number;
};

/** One row of totals. */
export type PastTotals = {
  /** What `by` asked for. Missing if the runs have none, such as no user. */
  readonly key?: string;
  /** When the time that `every` asked for begins. */
  readonly from?: number;
  readonly count: number;
  readonly failed: number;
  /**
   * Milliseconds from the beginning to the end of those that are done, with the time that a run has
   * waited. `mean` is the average, and 95 % took no longer than `high`. Missing if none is done.
   */
  readonly took?: { readonly mean: number; readonly high: number };
  readonly usage: PastUsage;
};

/** A page of runs, newest first. */
export type PastPage = PastWhere & {
  readonly first: number;
  /** Goes on after this run, the last one of the page before. */
  readonly after?: Pick<PastRun, 'id' | 'began'> | undefined;
};

/**
 * Keeps the history of runs. An adapter package provides one for a real
 * database. Give it to `createHistory`.
 *
 * @example
 * ```ts
 * const history = createHistory({ archive: createArchive(), log });
 * ```
 */
export type Archive = {
  /**
   * Adds steps, and adds or replaces runs, all or nothing. A batch has each run
   * once. A step that is saved already is left out. What is older than the run it has is
   * left out. A run keeps its first `began`, and its `tags` if the new one has none.
   */
  save(batch: {
    readonly runs: readonly (PastRun & PastContent)[];
    readonly steps: readonly PastStep[];
  }): Promise<void>;
  /** Finds runs, the one that began last first, without their content. */
  list(page: PastPage): Promise<readonly (PastRun & { readonly usage: PastUsage })[]>;
  count(where: PastWhere): Promise<PastCount>;
  /** Adds up runs or calls: the earliest time first, then the largest count, then by key. At most `first` rows. */
  totals(split: PastSplit & { readonly first: number }): Promise<readonly PastTotals[]>;
  /** Reads a run with its steps, in the order in which they began. */
  get(
    id: string,
  ): Promise<
    { readonly run: PastRun & PastContent; readonly steps: readonly PastStep[] } | undefined
  >;
  /** Removes runs with their steps. */
  delete(owner: PastOwner): Promise<void>;
  /** Removes up to `first` runs that have not changed since `before`, with their steps. Returns how many. */
  prune(opts: { readonly before: number; readonly first: number }): Promise<number>;
  /** Rejects if it cannot be reached. */
  check?(): Promise<void>;
};

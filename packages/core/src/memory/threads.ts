import type { Message } from '#src/agent/message';

/** A conversation, as listed by `memory.threads.list`. */
export type ThreadInfo = {
  readonly id: string;
  readonly name: string;
  /** Who it belongs to. */
  readonly user?: string | undefined;
  /** When it was last used, in milliseconds since 1970. */
  readonly time: number;
  /** When it began. */
  readonly begun: number;
  /** The thread that it is a copy of. */
  readonly from?: string | undefined;
  /** Your own data, such as whether it is pinned. */
  readonly data?: Readonly<Record<string, unknown>> | undefined;
};

/** One run of a conversation, with what was asked and answered. */
export type ThreadTurn = {
  /** The id of the run. */
  readonly run: string;
  /** When it began, in milliseconds since 1970. */
  readonly time: number;
  readonly messages: readonly Message[];
};

/**
 * The conversations of a memory. It does not know who asks, so check that a
 * thread belongs to the user before you show or change it.
 *
 * @example
 * ```ts
 * const recent = await memory.threads.list({ user: "ada", first: 20 });
 * const more = await memory.threads.list({ user: "ada", first: 20, after: recent.at(-1) });
 * ```
 */
export type Threads = {
  /**
   * Lists the threads of a user, the last used first, or those that have no
   * user. 50 by default. To get the next ones, pass the last thread as `after`.
   */
  readonly list: (opts?: {
    readonly user?: string | undefined;
    readonly first?: number;
    readonly after?: Pick<ThreadInfo, 'id' | 'time'> | undefined;
  }) => Promise<readonly ThreadInfo[]>;
  /**
   * Lists the threads of everyone, in the order of their ids. 50 by default. To get the next ones,
   * pass the id of the last one as `after`. Only for people who may see all of them.
   */
  readonly all: (opts?: {
    readonly first?: number;
    readonly after?: string | undefined;
  }) => Promise<readonly ThreadInfo[]>;
  readonly get: (id: string) => Promise<ThreadInfo | undefined>;
  /** Changes the name or your own data. Rejects with a {@link NotFoundError} if there is no such thread. */
  readonly set: (id: string, change: Partial<Pick<ThreadInfo, 'name' | 'data'>>) => Promise<void>;
  /** Reads the last turns, or all, word for word and oldest first. */
  readonly turns: (id: string, opts?: { readonly last?: number }) => Promise<readonly ThreadTurn[]>;
  /**
   * Copies a thread, so that both go on separately. `until` is the last run to
   * copy, for example to try another question from there. Rejects with a
   * {@link NotFoundError} if there is no such thread or run.
   *
   * @example
   * ```ts
   * const branch = await memory.threads.copy("t1", { until: run });
   * await app.run("chat", { prompt: "And in winter?", thread: branch.id, user: "ada" });
   * ```
   */
  readonly copy: (
    id: string,
    opts?: { readonly id?: string; readonly until?: string; readonly name?: string },
  ) => Promise<ThreadInfo>;
  /**
   * Takes out of a turn what the person did not get, for example because they interrupted the voice
   * that read the answer out. `text` is what they got of all answers of the run, word for word. What
   * tools have done stays. Rejects with a {@link NotFoundError} if there is no such turn. A summary
   * that was made before keeps what it says. For a run that is not over, see {@link CutError}.
   *
   * @example
   * ```ts
   * await memory.threads.cut("t1", { run, text: "It is sunny in Rome." });
   * ```
   */
  readonly cut: (
    id: string,
    turn: { readonly run: string; readonly text: string },
  ) => Promise<void>;
};

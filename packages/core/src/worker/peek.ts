import type { Data, Tools } from '#src/tool/tools';

/**
 * How one run is doing, as `app.peek` finds it.
 *
 * - `queued`: it waits for a worker, or until some time or event. One that failed and is tried
 *   again is queued too.
 * - `running`: a process works on it, or was cut off.
 * - `paused`: it waits for a person.
 * - `stopped` and `failed`: it does not go on by itself.
 * - `done`: it has returned, and its result is still kept.
 *
 * @example
 * ```ts
 * const seen = await app.peek("report", id);
 * if (seen.status === "done") show(seen.data);
 * ```
 */
export type Peeked<TData> = {
  readonly id: string;
  /** When this began, in milliseconds since 1970. */
  readonly time: number;
} & (
  | { readonly status: 'queued'; readonly until?: number }
  | { readonly status: 'running' | 'stopped' }
  | { readonly status: 'paused'; readonly question: unknown }
  | { readonly status: 'failed'; readonly error: string }
  | { readonly status: 'done'; readonly data: TData }
);

/** Looks at single runs. */
export type Peeking<TTools extends Tools<never>> = {
  /**
   * Looks at one run, without waiting for it. Rejects with a {@link NotFoundError} if there is no
   * such run of that tool, which is also so for one that returned and was not queued.
   * It does not check who asks: make sure that the run belongs to the caller.
   *
   * @example
   * ```ts
   * const { status } = await app.peek("report", id);
   * ```
   */
  peek: <TName extends keyof TTools>(
    name: TName,
    id: string,
  ) => Promise<Peeked<Data<TTools[TName]>>>;
};

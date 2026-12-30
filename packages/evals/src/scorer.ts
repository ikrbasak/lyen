/** How good a result is, from 0 to 1, and why. True is 1 and false is 0. */
export type Mark = boolean | number | { readonly score: number; readonly reason?: string };

/** What people read about a scorer or a report. */
export type About<TId extends string = string> = {
  /** The key in the scores of a report. */
  readonly id: TId;
  readonly name: string;
  readonly description: string;
};

/**
 * Says how good one result is. It gets the case, with whatever fields yours
 * have, and the result as `data`. A scorer that needs a field your cases do not
 * have is a compile error.
 *
 * @example
 * ```ts
 * const short: Scorer<{ data: string }, "short"> = {
 *   id: "short",
 *   name: "Short",
 *   description: "Has less than 200 characters",
 *   score: ({ data }) => data.length < 200,
 * };
 * ```
 */
export type Scorer<TSample, TId extends string = string> = {
  readonly score: (sample: TSample & { readonly signal: AbortSignal }) => Mark | Promise<Mark>;
} & About<TId>;

// The answer of an agent is its text. Everything else is read as JSON.
export function textof(data: unknown): string {
  if (typeof data === 'string') {
    return data;
  }
  if (
    typeof data === 'object' &&
    data !== null &&
    'text' in data &&
    typeof data.text === 'string'
  ) {
    return data.text;
  }
  return JSON.stringify(data) ?? '';
}

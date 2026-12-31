/**
 * Why the `signal` of a run aborts in this process although the run goes on in another one: its
 * worker was stopped, or another worker took over. Everything else that aborts a run means that it
 * is over, so check for this before you undo or cancel something outside.
 *
 * @example
 * ```ts
 * signal.addEventListener("abort", () => {
 *   if (!(signal.reason instanceof MovedError)) void shop.cancel(order);
 * });
 * ```
 */
export class MovedError extends Error {
  override readonly name = 'MovedError';
}

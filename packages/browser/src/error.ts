/**
 * Why something could not be done with a page:
 *
 * - `gone`: the page is closed, for example because the program restarted or
 *   nobody used it for a while. Its logins and what was typed are gone too.
 * - `changed`: the page has moved on, or the element is another one now.
 * - `blocked`: an address, a file or a field that is not allowed.
 * - `unsure`: the action may have been carried out, but nobody knows.
 * - `limit`: too many tabs or too much data.
 * - `failed`: the browser or the site could not do it.
 */
export type Reason = 'gone' | 'changed' | 'blocked' | 'unsure' | 'limit' | 'failed';

/**
 * Thrown when something could not be done with a page. The message is written
 * for a model. It never holds a secret that was filled in, but it can hold text
 * of the page. `retry` of a tool does not try again, because an action could
 * then happen twice.
 *
 * @example
 * ```ts
 * if (error instanceof PageError && error.reason === "gone") await startOver();
 * ```
 */
export class PageError extends Error {
  override readonly name = 'PageError';
  readonly reason: Reason;
  readonly isRetryable = false;

  constructor(reason: Reason, message: string) {
    super(message);
    this.reason = reason;
  }
}

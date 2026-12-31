/**
 * Why a platform did not do something:
 *
 * - `limited`: too many requests. `after` says how many milliseconds to wait.
 * - `offline`: it cannot be reached, took too long or has a problem. What was asked may be done.
 * - `unauthorized`: the token is wrong or was taken back.
 * - `gone`: the message, thread or channel does not exist any more.
 * - `refused`: it does not allow this, and never will.
 */
export type Reason = 'limited' | 'offline' | 'unauthorized' | 'gone' | 'refused';

/**
 * Thrown when a chat platform does not do what it was asked. The message has the platform's own
 * code of the error, and never a token or a text of a person.
 *
 * @example
 * ```ts
 * if (error instanceof PlatformError && error.reason === 'limited') await sleep(error.after);
 * ```
 */
export class PlatformError extends Error {
  override readonly name = 'PlatformError';
  readonly reason: Reason;
  /** What the platform calls the error. */
  readonly code: string;
  /** Milliseconds to wait before the next try. */
  readonly after: number;

  constructor(reason: Reason, code: string, options: ErrorOptions & { after?: number } = {}) {
    super(`The chat platform did not do it: ${code}`, options);
    this.reason = reason;
    this.code = code;
    this.after = options.after ?? 0;
  }
}

/**
 * Thrown by `receive` of a platform when a request is not from the platform, too old or not
 * readable. `status` is what the sender gets, without a reason.
 *
 * @example
 * ```ts
 * if (!signed) throw new RequestError(401, 'The signature is wrong');
 * ```
 */
export class RequestError extends Error {
  override readonly name = 'RequestError';
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

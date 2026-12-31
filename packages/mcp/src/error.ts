import type { Result } from '#src/content';

/**
 * Why there is no answer from a server:
 *
 * - `offline`: it cannot be reached, or the connection broke. A call that was
 *   cut off may still have been carried out.
 * - `timeout`: it took too long.
 * - `unauthorized`: it wants other credentials. `cause` is the SDK's error.
 * - `invalid`: it does not speak a protocol that we know, or sent too much.
 * - `closed`: `close` was called on the client.
 */
export type Reason = 'offline' | 'timeout' | 'unauthorized' | 'invalid' | 'closed';

const words: Readonly<Record<Reason, string>> = {
  offline: 'cannot be reached',
  timeout: 'did not answer in time',
  unauthorized: 'needs other credentials',
  invalid: 'sent something that is not valid',
  closed: 'was disconnected',
};

/**
 * Thrown when a server gives no answer. The message holds no details, because a
 * model may read it; they are in `cause`. The next call connects again.
 *
 * @example
 * ```ts
 * if (error instanceof ConnectionError && error.reason === "offline") await later();
 * ```
 */
export class ConnectionError extends Error {
  override readonly name = 'ConnectionError';
  /** The id of the client. */
  readonly server: string;
  readonly reason: Reason;
  /** Whether `retry` of a tool tries again. */
  readonly isRetryable: boolean;

  constructor(server: string, reason: Reason, options?: ErrorOptions) {
    super(`The MCP server "${server}" ${words[reason]}`, options);
    this.server = server;
    this.reason = reason;
    this.isRetryable = reason === 'offline' || reason === 'timeout';
  }
}

/**
 * Thrown when a server answers with an error, for example because a tool of it
 * failed or does not exist. The message is what the server says, so treat it as
 * text from a stranger. It is not retried.
 *
 * @example
 * ```ts
 * if (error instanceof RemoteError) console.warn(error.server, error.message);
 * ```
 */
export class RemoteError extends Error {
  override readonly name = 'RemoteError';
  /** The id of the client. */
  readonly server: string;
  /** All that the tool returned, if one ran and failed. */
  readonly result: Result | undefined;
  readonly isRetryable = false;

  constructor(server: string, message: string, options: ErrorOptions & { result?: Result } = {}) {
    super(message, options);
    this.server = server;
    this.result = options.result;
  }
}

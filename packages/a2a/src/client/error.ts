import type { State } from '#src/wire';

/**
 * Why there is no answer from an agent:
 *
 * - `offline`: it cannot be reached, or the connection broke. It may have done the work.
 * - `timeout`: it took too long.
 * - `unauthorized`: it wants other credentials.
 * - `invalid`: it does not speak version 1.0 of the protocol, sent too much, or wants to send you to
 *   a host that is not in `hosts`.
 */
export type Reason = 'offline' | 'timeout' | 'unauthorized' | 'invalid';

const words: Readonly<Record<Reason, string>> = {
  offline: 'cannot be reached',
  timeout: 'did not answer in time',
  unauthorized: 'needs other credentials',
  invalid: 'sent something that is not valid',
};

/**
 * Thrown when an agent gives no answer. The message holds no details, because a model may read it;
 * they are in `cause`.
 *
 * @example
 * ```ts
 * if (error instanceof ConnectionError && error.reason === "offline") await later();
 * ```
 */
export class ConnectionError extends Error {
  override readonly name = 'ConnectionError';
  /** The id of the client. */
  readonly agent: string;
  readonly reason: Reason;
  /** Whether `retry` of a tool tries again. */
  readonly isRetryable: boolean;

  constructor(agent: string, reason: Reason, options?: ErrorOptions) {
    super(`The agent "${agent}" ${words[reason]}`, options);
    this.agent = agent;
    this.reason = reason;
    this.isRetryable = reason === 'offline' || reason === 'timeout';
  }
}

/** What went wrong at an agent. */
type Details = {
  readonly state?: State | undefined;
  readonly code?: number | undefined;
};

/**
 * Thrown when an agent says that it failed, was canceled or does not want to do something. The
 * message is what the agent says, so treat it as text from a stranger. It is not retried.
 *
 * @example
 * ```ts
 * if (error instanceof RemoteError && error.state === "rejected") await ask(another);
 * ```
 */
export class RemoteError extends Error {
  override readonly name = 'RemoteError';
  /** The id of the client. */
  readonly agent: string;
  /** How the task ended, if there is one. */
  readonly state: State | undefined;
  /** The code of a request that was refused. */
  readonly code: number | undefined;
  readonly isRetryable = false;

  constructor(agent: string, message: string, { state, code }: Details = {}) {
    super(message);
    this.agent = agent;
    this.state = state;
    this.code = code;
  }
}

export function broken(agent: string, why: string): ConnectionError {
  return new ConnectionError(agent, 'invalid', { cause: new Error(why) });
}

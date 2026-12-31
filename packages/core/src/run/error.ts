import type { StandardSchemaV1 } from '@standard-schema/spec';

/**
 * Thrown when the input for a tool does not match its schema. The tool's `run`
 * has not been called. `tool` is the tool's id and `issues` are the problems
 * the schema reported.
 *
 * @example
 * ```ts
 * try {
 *   await app.run("user", input);
 * } catch (error) {
 *   if (error instanceof ValidationError) console.error(error.issues);
 * }
 * ```
 */
export class ValidationError extends Error {
  override readonly name = 'ValidationError';
  readonly tool: string;
  readonly issues: readonly StandardSchemaV1.Issue[];

  constructor(tool: string, issues: readonly StandardSchemaV1.Issue[]) {
    super(`Invalid input for tool "${tool}": ${issues.map((issue) => issue.message).join('; ')}`);
    this.tool = tool;
    this.issues = issues;
  }
}

/**
 * Thrown when a name, or the id of something saved, matches nothing.
 *
 * @example
 * ```ts
 * if (error instanceof NotFoundError) console.error(error.key);
 * ```
 */
export class NotFoundError extends Error {
  override readonly name = 'NotFoundError';
  /** The name or id that was looked up. */
  readonly key: string;

  constructor(kind: 'tool' | 'run' | 'cron' | 'thread' | 'entry', key: string) {
    super(`Unknown ${kind}: ${key}`);
    this.key = key;
  }
}

/**
 * Thrown when a person declines a tool that needs approval. The tool's `run`
 * has not been called.
 *
 * @example
 * ```ts
 * if (error instanceof DeclinedError) console.log(`${error.tool} was declined`);
 * ```
 */
export class DeclinedError extends Error {
  override readonly name = 'DeclinedError';
  /** The id of the tool. */
  readonly tool: string;

  constructor(tool: string) {
    super(`Tool "${tool}" was declined`);
    this.tool = tool;
  }
}

/**
 * Thrown when an agent reaches its `limit` before it has an answer.
 *
 * @example
 * ```ts
 * if (error instanceof LimitError) console.log(`Stopped after ${error.max} ${error.kind}`);
 * ```
 */
export class LimitError extends Error {
  override readonly name = 'LimitError';
  /** The id of the agent. */
  readonly tool: string;
  readonly kind: 'steps' | 'tokens' | 'cost';
  readonly max: number;

  constructor(tool: string, kind: 'steps' | 'tokens' | 'cost', max: number) {
    super(`Agent "${tool}" stopped at its limit of ${max} ${kind}`);
    this.tool = tool;
    this.kind = kind;
    this.max = max;
  }
}

/**
 * Thrown when a request is longer than the context of a model. The package that
 * adapts a model throws it, so that an agent with `compact` can shorten the
 * conversation and ask again. It reaches you when that was not enough.
 *
 * @example
 * ```ts
 * if (error instanceof ContextError) console.log(`Too long for ${error.model}`, error.cause);
 * ```
 */
export class ContextError extends Error {
  override readonly name = 'ContextError';
  /** The id of the model. */
  readonly model: string;

  constructor(model: string, opts?: ErrorOptions) {
    super(`The conversation is too long for the context of model "${model}"`, opts);
    this.model = model;
  }
}

/**
 * Thrown when a guard blocks a text. For the result of a tool, the model sees
 * the reason instead, and the run goes on.
 *
 * @example
 * ```ts
 * if (error instanceof GuardError) console.log(`${error.guard}: ${error.reason}`);
 * ```
 */
export class GuardError extends Error {
  override readonly name = 'GuardError';
  /** The id of the guard. */
  readonly guard: string;
  /** Whether it was sent by a person, written by the model or returned by a tool. */
  readonly on: 'input' | 'output' | 'result';
  readonly reason: string;

  constructor(guard: string, on: 'input' | 'output' | 'result', reason: string) {
    super(`Guard "${guard}" blocked the ${on}: ${reason}`);
    this.guard = guard;
    this.on = on;
    this.reason = reason;
  }
}

/**
 * Thrown when `app.stop` ended a run. Its progress is saved: pass `id` to
 * `app.continue` to go on.
 *
 * @example
 * ```ts
 * if (error instanceof StoppedError) await app.continue("chat", error.id);
 * ```
 */
export class StoppedError extends Error {
  override readonly name = 'StoppedError';
  /** The id of the run. */
  readonly id: string;

  constructor(id: string) {
    super(`Run ${id} was stopped`);
    this.id = id;
  }
}

/**
 * Thrown by `app.result` when a queued run has failed for the last time. Its
 * progress is saved: pass `id` to `app.continue` to go on.
 *
 * @example
 * ```ts
 * if (error instanceof FailedError) console.error(error.id, error.reason);
 * ```
 */
export class FailedError extends Error {
  override readonly name = 'FailedError';
  /** The id of the run. */
  readonly id: string;
  /** The message of the last error. */
  readonly reason: string;

  constructor(id: string, reason: string) {
    super(`Run ${id} failed: ${reason}`);
    this.id = id;
    this.reason = reason;
  }
}

/**
 * Thrown when a run is started, continued or dropped while it is still running
 * in this process.
 *
 * @example
 * ```ts
 * if (error instanceof BusyError) await app.stop(error.id);
 * ```
 */
export class BusyError extends Error {
  override readonly name = 'BusyError';
  /** The id of the run. */
  readonly id: string;

  constructor(id: string) {
    super(`Run ${id} is still running`);
    this.id = id;
  }
}

/**
 * Thrown when a run pauses to wait for an answer. The run is saved: pass `id`
 * and the answer to `app.resume` to continue it.
 *
 * @example
 * ```ts
 * if (error instanceof SuspendedError) await app.resume("refund", error.id, true);
 * ```
 */
export class SuspendedError extends Error {
  override readonly name = 'SuspendedError';
  /** The id of the paused run. */
  readonly id: string;
  /** What the run is waiting for, as passed to `ask`. */
  readonly question: unknown;
  /** The progress to continue from. */
  readonly state: unknown;
  /** When the run goes on by itself, in milliseconds since 1970, if any part of it sleeps. */
  readonly until: number | undefined;

  constructor(opts: { id: string; question: unknown; state: unknown; until?: number | undefined }) {
    super(`Run ${opts.id} is waiting`);
    this.id = opts.id;
    this.question = opts.question;
    this.state = opts.state;
    this.until = opts.until;
  }
}

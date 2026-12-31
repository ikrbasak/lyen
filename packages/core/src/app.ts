import type { Vitals } from '#src/health';
import type { Control } from '#src/run/track';
import type { Topic } from '#src/run/topic';
import type { In, Out, Schema } from '#src/tool/schema';
import type { Data, Tools } from '#src/tool/tools';
import type { WorkSettings } from '#src/worker/hub';
import type { Worker } from '#src/worker/worker';
import type { Stream } from '#src/run/stream';

// The dependencies of one tool that are given with each run.
type Own<TContext, TTool extends Tools<never>[string]> = Pick<
  TContext,
  keyof TContext & TTool['needs'][number]
>;

/** The last argument of a run: required only if the tool needs context. */
export type More<TContext, TOptions = RunOptions> = [keyof TContext] extends [never]
  ? [opts?: TOptions]
  : [opts: TOptions & { readonly context: TContext }];

/** Settings for one run. */
export type RunOptions = {
  /** Cancels the run when it aborts. */
  readonly signal?: AbortSignal;
};

/** Settings for a new run. */
export type NewRunOptions = {
  /** A unique id for the run. A random one by default. */
  readonly id?: string;
} & RunOptions;

/** Settings for a queued run. */
export type QueueOptions = {
  /** A unique id for the run. An id that is already queued is not queued again. A random one by default. */
  readonly id?: string;
  /** Milliseconds to wait before it may start. */
  readonly delay?: number;
  /**
   * How often a run that failed starts again, from its last saved progress. The
   * wait doubles each time and starts at `delay`. 3 times and one second by default.
   */
  readonly retry?: { readonly max: number; readonly delay?: number };
  /** Milliseconds for which `app.result` finds the result. One hour by default, and 0 keeps nothing. */
  readonly keep?: number;
};

/** When to stop waiting for a run. */
export type ResultOptions = {
  /** Stops waiting when it aborts. The run goes on. */
  readonly signal?: AbortSignal;
};

// Context is only asked for when the tool needs it.
type Late<TContext> = [keyof TContext] extends [never]
  ? { readonly context?: never }
  : { readonly context: TContext };

/**
 * Queues a run each time a schedule comes. `cron` has five fields: minute, hour,
 * day, month and weekday.
 *
 * @example
 * ```ts
 * const daily = {
 *   id: "daily",
 *   name: "Daily report",
 *   description: "Mails the numbers of the day before",
 *   run: "report",
 *   input: {},
 *   cron: "0 9 * * 1-5",
 *   zone: "Europe/Paris",
 * } as const;
 * app.work({ crons: [daily] });
 * ```
 */
export type Cron<TTools extends Tools<never>, TContext> = {
  readonly [TName in keyof TTools]: {
    /** A unique id for the schedule. */
    readonly id: string;
    /** What people see. */
    readonly name: string;
    /** What it is for. */
    readonly description: string;
    /** The key of the tool. */
    readonly run: TName;
    readonly input: In<TTools[TName]['input']>;
    readonly cron: string;
    /** UTC by default. */
    readonly zone?: string;
  } & Late<Own<TContext, TTools[TName]>>;
}[keyof TTools];

/** Which tool an event runs, and with what. */
export type Trigger<TTools extends Tools<never>, TContext, TName extends keyof TTools, TEvent> = {
  /** A unique id for the trigger. */
  readonly id: string;
  /** What people see. */
  readonly name: string;
  /** What it is for. */
  readonly description: string;
  /** The key of the tool. */
  readonly run: TName;
  /** Runs the tool only if this returns true. */
  readonly when?: (data: TEvent) => boolean;
  readonly input: (data: TEvent) => In<TTools[TName]['input']>;
} & ([keyof Own<TContext, TTools[TName]>] extends [never]
  ? { readonly context?: never }
  : { readonly context: (data: TEvent) => Own<TContext, TTools[TName]> });

/** What `app.work` takes. */
export type WorkOptions<TTools extends Tools<never>, TContext> = {
  /** How many runs of one tool may be active at once in this worker. */
  readonly limits?: { readonly [TName in keyof TTools]?: number };
  readonly crons?: readonly Cron<TTools, TContext>[];
} & WorkSettings;

/**
 * A set of tools with their dependencies filled in. Returned by the `start`
 * function of a kit.
 *
 * @example
 * ```ts
 * const app = start({ tools: { user }, deps: { db }, log });
 * const data = await app.run("user", { id: "1" });
 * ```
 */
export type App<TTools extends Tools<never>, TContext = Record<never, never>> = {
  /**
   * Runs the tool registered under `name`. Validates `input` first, then passes
   * the tool only the dependencies it declared. Rejects with a
   * {@link ValidationError} if `input` is invalid, with {@link SuspendedError} if
   * the run pauses, or with whatever the tool throws.
   *
   * @example
   * ```ts
   * const data = await app.run("user", { id: "1" });
   * ```
   */
  run: <TName extends keyof TTools>(
    name: TName,
    input: In<TTools[TName]['input']>,
    ...more: More<Own<TContext, TTools[TName]>, NewRunOptions>
  ) => Promise<Data<TTools[TName]>>;
  /**
   * Runs a tool and reports what happens on the way. Fails like `run`, through
   * the stream's `result`.
   *
   * @example
   * ```ts
   * for await (const text of app.stream("chat", "Hi").text()) console.log(text);
   * ```
   */
  stream: <TName extends keyof TTools>(
    name: TName,
    input: In<TTools[TName]['input']>,
    ...more: More<Own<TContext, TTools[TName]>, NewRunOptions>
  ) => Stream<Data<TTools[TName]>>;
  /**
   * Continues a paused run with an answer. Rejects with a {@link NotFoundError}
   * if there is no such run of that tool, and with a {@link ValidationError} if
   * the answer is invalid; the run then stays paused.
   *
   * @example
   * ```ts
   * const data = await app.resume("refund", id, true);
   * ```
   */
  resume: <TName extends keyof TTools>(
    name: TName,
    id: string,
    answer: unknown,
    ...more: More<Own<TContext, TTools[TName]>>
  ) => Promise<Data<TTools[TName]>>;
  /**
   * Goes on with a run that was stopped, failed, reached a limit or was cut off
   * by a crash, from its last saved progress. Finished model calls, tool calls
   * and steps are not repeated; a tool call that was cut off is. Rejects with a
   * {@link NotFoundError} if nothing was saved.
   *
   * @example
   * ```ts
   * for (const { id, name, status } of await app.runs()) {
   *   if (name === "chat" && status === "running") await app.continue(name, id);
   * }
   * ```
   */
  continue: <TName extends keyof TTools>(
    name: TName,
    id: string,
    ...more: More<Own<TContext, TTools[TName]>>
  ) => Promise<Data<TTools[TName]>>;
  /**
   * Leaves a run to a worker, and resolves to its id once it is saved. The
   * worker can be in any process that shares the `store`. The input and context
   * are saved, so they must be plain data. Rejects with a
   * {@link ValidationError} if `input` is invalid.
   *
   * @example
   * ```ts
   * const id = await app.queue("report", { month: 5 }, { delay: 60_000 });
   * ```
   */
  queue: <TName extends keyof TTools>(
    name: TName,
    input: In<TTools[TName]['input']>,
    ...more: More<Own<TContext, TTools[TName]>, QueueOptions>
  ) => Promise<string>;
  /**
   * Waits for a queued run, and resolves to what it returned, as plain data.
   * Rejects with a {@link FailedError} when no try is left, with a
   * {@link SuspendedError} when a person must answer first, with a
   * {@link StoppedError} if it was stopped, and with a {@link NotFoundError} if
   * there is no such run of that tool or its result is no longer kept.
   *
   * @example
   * ```ts
   * const id = await app.queue("report", { month: 5 });
   * const report = await app.result("report", id, { signal: AbortSignal.timeout(60_000) });
   * ```
   */
  result: <TName extends keyof TTools>(
    name: TName,
    id: string,
    opts?: ResultOptions,
  ) => Promise<Data<TTools[TName]>>;
  /**
   * Joins a run, wherever it is active: started with `run` or `stream`, or left
   * to a worker. First come the events it has had since it last started, with
   * each text in one piece, and then the new ones. For a queued run it stays
   * through waits and new tries. Needs `events` to reach other processes.
   * `result` fails like that of `app.result`. Ending it does not end the run.
   *
   * @example
   * ```ts
   * // After a reload of the page, with the id from before.
   * for await (const text of app.follow("chat", id).text()) console.log(text);
   * ```
   */
  follow: <TName extends keyof TTools>(
    name: TName,
    id: string,
    opts?: ResultOptions,
  ) => Stream<Data<TTools[TName]>>;
  /**
   * Answers a queued run that waits for a person, and leaves it to a worker. An
   * answer that turns out to be invalid is logged, and the run waits for another.
   * Rejects with a {@link NotFoundError} if no queued run with this id waits.
   *
   * @example
   * ```ts
   * await app.answer(id, true);
   * ```
   */
  answer: (id: string, value: unknown) => Promise<void>;
  /**
   * Sends an event, which a worker hands to triggers and to runs that wait for
   * it. Resolves to the id of the event once it is saved. Rejects with a
   * {@link ValidationError} if `data` is invalid.
   *
   * @example
   * ```ts
   * await app.send(paid, { order: "7", total: 20 });
   * ```
   */
  send: <TSchema extends Schema>(topic: Topic<TSchema>, data: In<TSchema>) => Promise<string>;
  /**
   * Queues a run for each event of a topic. Every process that starts a worker
   * must have the same triggers, so call it before `work`. Throws if two
   * triggers have the same id. A trigger that throws, or gives an invalid
   * input, is logged and skipped.
   *
   * @example
   * ```ts
   * app.on(paid, {
   *   id: "receipt",
   *   name: "Receipt",
   *   description: "Mails a receipt for every order",
   *   run: "mail",
   *   input: ({ order }) => ({ order }),
   * });
   * ```
   */
  on: <TSchema extends Schema, TName extends keyof TTools>(
    topic: Topic<TSchema>,
    trigger: Trigger<TTools, TContext, TName, Out<TSchema>>,
  ) => void;
  /**
   * Starts a worker that takes queued runs. A run that sleeps holds no process,
   * and one whose process is gone goes on in another worker from its last saved
   * progress. A tool call that was cut off runs again.
   *
   * @example
   * ```ts
   * const worker = app.work({ limit: 20, limits: { report: 2 } });
   * ```
   */
  work: (opts?: WorkOptions<TTools, TContext>) => Worker;
} & Control &
  Vitals;

import type { In } from '#src/tool/schema';
import type { Own, Tools } from '#src/tool/tools';
import type { Tags } from '#src/service/trace';
import type { WorkSettings } from '#src/worker/hub';
import type { Limits } from '#src/worker/limit';

/** The last argument of a run: required only if the tool needs context. */
export type More<TContext, TOptions = RunOptions> = [keyof TContext] extends [never]
  ? [opts?: TOptions]
  : [opts: TOptions & { readonly context: TContext }];

/** Settings for one run. */
export type RunOptions = {
  /** Cancels the run when it aborts. */
  readonly signal?: AbortSignal;
  /**
   * Labels for traces, such as the plan of a customer or an experiment. They are sent as they are,
   * so leave out personal data. A queued run that
   * goes on keeps its own unless you pass others, and any other run needs them again.
   */
  readonly tags?: Tags;
};

/** The names of the steps of a workflow or graph. Other tools have none. */
export type Steps<TTool> = TTool extends { readonly steps: readonly (infer TStep)[] }
  ? TStep
  : never;

/** The last argument of `app.restart`. */
export type Restart<TContext, TStep> = [
  opts: More<TContext, RunOptions & { readonly from: TStep }>[0] & { readonly from: TStep },
];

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
  /**
   * Labels for traces, such as the plan of a customer or an experiment. They are sent as they are,
   * so leave out personal data. The run keeps them until it ends.
   */
  readonly tags?: Tags;
};

/** Which question an answer is for. */
export type AnswerOptions = {
  /**
   * When the run paused, from `app.runs` or `app.listen`. The answer then only counts for that
   * pause, so a late click cannot answer a question that came after it.
   */
  readonly time?: number;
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
  /** How often each tool may run. A number is how many may be active at once in this worker. */
  readonly limits?: Limits<TTools, TContext>;
  readonly crons?: readonly Cron<TTools, TContext>[];
} & WorkSettings;

import { tracker } from '#src/run/track';
import type { Control } from '#src/run/track';
import { exec, find } from '#src/tool/exec';
import type { Bag } from '#src/tool/exec';
import type { Logger } from '#src/service/log';
import type { In, Schema } from '#src/tool/schema';
import { root } from '#src/run/scope';
import type { Scope } from '#src/run/scope';
import { createStore } from '#src/service/store';
import type { Store } from '#src/service/store';
import { feed, texts } from '#src/run/stream';
import type { Stream } from '#src/run/stream';
import type { Tool } from '#src/tool/tool';
import type { Tracer } from '#src/service/trace';

/** Tools by the key they are registered under. */
export type Tools<TDeps> = Readonly<Record<string, Tool<TDeps, keyof TDeps, Schema, unknown>>>;

/** The union of the dependency keys that a set of tools needs. */
export type Needs<TTools extends Tools<never>> = TTools[keyof TTools]['needs'][number];

/** What a tool returns. */
export type Data<TTool extends Tools<never>[string]> = Awaited<ReturnType<TTool['run']>>;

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
export interface RunOptions {
  /** Cancels the run when it aborts. */
  readonly signal?: AbortSignal;
}

/** Settings for a new run. */
export interface NewRunOptions extends RunOptions {
  /** A unique id for the run. A random one by default. */
  readonly id?: string;
}

/**
 * A set of tools with their dependencies filled in. Returned by the `start`
 * function of a kit.
 *
 * @example
 * ```ts
 * const app = start({ tools: { user }, deps: { db } });
 * const data = await app.run("user", { id: "1" });
 * ```
 */
export interface App<TTools extends Tools<never>, TContext = Record<never, never>> extends Control {
  /** The registered tools. */
  readonly tools: TTools;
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
}

/** What `start` takes besides `tools` and `deps`. */
export interface Services {
  /** Where paused runs and conversations are kept. In memory by default. */
  readonly store?: Store;
  /** Your Pino logger. Without one, nothing is logged. */
  readonly log?: Logger;
  /** Off by default. */
  readonly trace?: Tracer;
}

interface LooseOptions extends NewRunOptions {
  readonly context?: Bag;
}

interface Runner extends Control {
  readonly tools: Tools<Bag>;
  readonly run: (name: string, input: unknown, opts?: LooseOptions) => Promise<unknown>;
  readonly stream: (name: string, input: unknown, opts?: LooseOptions) => Stream<unknown>;
  readonly resume: (
    name: string,
    id: string,
    answer: unknown,
    opts?: LooseOptions,
  ) => Promise<unknown>;
  readonly continue: (name: string, id: string, opts?: LooseOptions) => Promise<unknown>;
}

async function pipe(work: Promise<unknown>, close: () => void): Promise<unknown> {
  try {
    return await work;
  } finally {
    close();
  }
}

/** What the `start` function of a kit takes. */
export type StartOptions<
  TDeps,
  TTools extends Tools<TDeps>,
  TLate extends keyof TDeps,
> = Services & {
  readonly tools: TTools;
  /** What the tools need together, without what `context` lists. */
  readonly deps: Pick<TDeps, Exclude<Needs<TTools>, TLate>>;
  /** The dependencies that differ per run, such as the signed-in user. Pass them with each run. */
  readonly context?: readonly TLate[];
};

// Two signatures because the compiler cannot link a tool looked up by key to its
// own input, deps and result. Callers see the first, which the type tests cover.
export function launch<TDeps, TTools extends Tools<TDeps>, TLate extends keyof TDeps>(
  opts: StartOptions<TDeps, TTools, TLate>,
): App<TTools, Pick<TDeps, TLate>>;
export function launch(opts: { tools: Tools<Bag>; deps: Bag } & Services): Pick<Runner, 'tools'> {
  const { tools, deps, store = createStore(), log, trace } = opts;
  const base = { store, trace, ...(log && { log }) };
  const active = tracker(store, async ({ name, input, context }, scope) =>
    exec({
      name,
      tool: find(tools, name),
      deps: context ? { ...deps, ...context } : deps,
      input,
      scope,
    }),
  );
  const { go } = active;

  async function again(
    { name, id, answer }: { name: string; id: string; answer?: Scope['answer'] },
    { context, ...rest }: LooseOptions = {},
  ): Promise<unknown> {
    const old = await active.load(name, id);
    const { input, state } = old;
    return go({ name, input, context, old }, root({ ...base, ...rest, id, state, answer }));
  }

  const app: Runner = {
    tools,
    run: async (name, input, { context, ...rest } = {}) =>
      go({ name, input, context }, root({ ...base, ...rest })),
    stream: (name, input, { context, ...rest } = {}) => {
      const { events, push, close } = feed();
      const scope = root({ ...base, ...rest, emit: push });
      const result = pipe(go({ name, input, context }, scope), close);
      // A caller may only read the events, so an unread failure is not a crash.
      void Promise.allSettled([result]);
      return {
        id: scope.id,
        result,
        text: () => texts(events),
        [Symbol.asyncIterator]: () => events[Symbol.asyncIterator](),
      };
    },
    resume: async (name, id, answer, more) => again({ name, id, answer: { value: answer } }, more),
    continue: async (name, id, more) => again({ name, id }, more),
    stop: active.stop,
    nudge: active.nudge,
    runs: active.runs,
    drop: active.drop,
  };
  return app;
}

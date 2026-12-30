import { tracker } from '#src/run/track';
import type { Control } from '#src/run/track';
import { exec, find } from '#src/tool/exec';
import type { Bag } from '#src/tool/exec';
import type { In } from '#src/tool/schema';
import { root } from '#src/run/scope';
import type { Scope } from '#src/run/scope';
import { createCache } from '#src/service/cache';
import { createStore } from '#src/service/store';
import type { Agents, Checked, Given, Merge, Services, StartOptions, Workflows } from '#src/start';
import type { Part } from '#src/tool/tool';
import type { Data, Needs, Tools } from '#src/tool/tools';
import { feed, texts } from '#src/run/stream';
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
} & Control;

type LooseOptions = {
  readonly context?: Bag;
} & NewRunOptions;

type Runner = {
  readonly run: (name: string, input: unknown, opts?: LooseOptions) => Promise<unknown>;
  readonly stream: (name: string, input: unknown, opts?: LooseOptions) => Stream<unknown>;
  readonly resume: (
    name: string,
    id: string,
    answer: unknown,
    opts?: LooseOptions,
  ) => Promise<unknown>;
  readonly continue: (name: string, id: string, opts?: LooseOptions) => Promise<unknown>;
} & Control;

async function pipe(work: Promise<unknown>, close: () => void): Promise<unknown> {
  try {
    return await work;
  } finally {
    close();
  }
}

type LooseStart = {
  readonly agents?: Tools<Bag>;
  readonly workflows?: Tools<Bag>;
  readonly tools?: Tools<Bag>;
  readonly deps?: Bag;
} & Services;

// Two things with one id could not be told apart in logs and traces.
function unique(parts: readonly Part[], seen = new Map<string, Part>()): void {
  for (const part of parts) {
    const { id } = part;
    const old = seen.get(id);
    if (old && old !== part) {
      throw new Error(`Two different things have the id "${id}"`);
    }
    if (!old) {
      seen.set(id, part);
      unique(part.parts ?? [], seen);
    }
  }
}

// Everything that can be run, by name.
function register({ agents, workflows, tools }: LooseStart): Tools<Bag> {
  const all = [agents, workflows, tools].flatMap((group) => Object.entries(group ?? {}));
  const res = Object.fromEntries(all);
  if (Object.keys(res).length < all.length) {
    throw new Error('Two entries of `start` have the same name');
  }
  unique(Object.values(res));
  return res;
}

// No keys, for a group that is left out.
type None = Record<never, never>;

// Two signatures because the compiler cannot link a tool looked up by key to its
// own input, deps and result. Callers see the first, which the type tests cover.
export function launch<
  TDeps,
  TTools extends Tools<TDeps> = None,
  TAgents extends Agents<TDeps> = None,
  TFlows extends Workflows<TDeps> = None,
  TLate extends keyof TDeps = never,
>(
  opts: StartOptions<TDeps, TTools, TAgents, TFlows, TLate> &
    Given<TDeps, Exclude<Needs<TTools> | Needs<TAgents> | Needs<TFlows>, TLate>> &
    Checked<TTools, TAgents, TFlows>,
): App<NoInfer<Merge<TTools, TAgents, TFlows>>, Pick<TDeps, TLate>>;
export function launch(opts: LooseStart): Control {
  const { deps = {}, store = createStore(), cache = createCache(), events, log, trace } = opts;
  const tools = register(opts);
  const base = { store, cache, trace, log };
  const active = tracker({ store, events, log }, async ({ name, input, context }, scope) =>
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
    run: async (name, input, { context, ...rest } = {}) =>
      go({ name, input, context }, root({ ...base, ...rest })),
    stream: (name, input, { context, ...rest } = {}) => {
      const { events: heard, push, close } = feed();
      const scope = root({ ...base, ...rest, emit: push });
      const result = pipe(go({ name, input, context }, scope), close);
      // A caller may only read the events, so an unread failure is not a crash.
      void Promise.allSettled([result]);
      return {
        id: scope.id,
        result,
        text: () => texts(heard),
        [Symbol.asyncIterator]: () => heard[Symbol.asyncIterator](),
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

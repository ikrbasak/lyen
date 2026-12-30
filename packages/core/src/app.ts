import { NotFoundError, SuspendedError } from '#src/run/error';
import { exec } from '#src/tool/exec';
import type { Bag, Unit } from '#src/tool/exec';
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

/** Settings for one run. */
export interface RunOptions {
  /** Cancels the run when it aborts. */
  readonly signal?: AbortSignal;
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
export interface App<TTools extends Tools<never>> {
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
    opts?: RunOptions,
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
    opts?: RunOptions,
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
    opts?: RunOptions,
  ) => Promise<Data<TTools[TName]>>;
}

/** What `start` takes besides `tools` and `deps`. */
export interface Services {
  /** Where paused runs and conversations are kept. In memory by default. */
  readonly store?: Store;
  /** Off by default. */
  readonly log?: Logger;
  /** Off by default. */
  readonly trace?: Tracer;
}

interface Paused {
  readonly name: string;
  readonly input: unknown;
  readonly state: unknown;
}

function ispaused(value: unknown): value is Paused {
  return typeof value === 'object' && value !== null && 'name' in value && 'state' in value;
}

interface Runner {
  readonly tools: Tools<Bag>;
  readonly run: (name: string, input: unknown, opts?: RunOptions) => Promise<unknown>;
  readonly stream: (name: string, input: unknown, opts?: RunOptions) => Stream<unknown>;
  readonly resume: (
    name: string,
    id: string,
    answer: unknown,
    opts?: RunOptions,
  ) => Promise<unknown>;
}

export function find(tools: Tools<Bag>, name: string): Unit {
  // A model can make up any name, including one like `constructor`.
  const tool = Object.hasOwn(tools, name) ? tools[name] : undefined;
  if (!tool) {
    throw new NotFoundError('tool', name);
  }
  return tool;
}

async function pipe(work: Promise<unknown>, close: () => void): Promise<unknown> {
  try {
    return await work;
  } finally {
    close();
  }
}

// Two signatures because the compiler cannot link a tool looked up by key to its
// own input, deps and result. Callers see the first, which the type tests cover.
export function launch<TDeps, TTools extends Tools<TDeps>>(
  opts: { tools: TTools; deps: Pick<TDeps, Needs<TTools>> } & Services,
): App<TTools>;
export function launch(opts: { tools: Tools<Bag>; deps: Bag } & Services): Runner {
  const { tools, deps, store = createStore(), log, trace } = opts;
  const base = { store, trace, ...(log && { log }) };

  async function go(name: string, input: unknown, scope: Scope): Promise<unknown> {
    const key = `run/${scope.id}`;
    try {
      const data = await exec({ name, tool: find(tools, name), deps, input, scope });
      if (scope.answer) {
        await store.delete(key);
      }
      return data;
    } catch (error) {
      if (error instanceof SuspendedError) {
        await store.set(key, { name, input, state: error.state });
      }
      throw error;
    }
  }

  const app: Runner = {
    tools,
    run: async (name, input, more) => go(name, input, root({ ...base, ...more })),
    stream: (name, input, more) => {
      const { events, push, close } = feed();
      const scope = root({ ...base, ...more, emit: push });
      const result = pipe(go(name, input, scope), close);
      // A caller may only read the events, so an unread failure is not a crash.
      void Promise.allSettled([result]);
      return {
        id: scope.id,
        result,
        text: () => texts(events),
        [Symbol.asyncIterator]: () => events[Symbol.asyncIterator](),
      };
    },
    resume: async (name, id, answer, more) => {
      const old = await store.get(`run/${id}`);
      if (!ispaused(old) || old.name !== name) {
        throw new NotFoundError('run', id);
      }
      const { input, state } = old;
      return go(name, input, root({ ...base, ...more, id, state, answer: { value: answer } }));
    },
  };
  return app;
}

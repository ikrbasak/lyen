import type { Memory } from '#src/memory/memory';
import type { Out, Schema } from '#src/tool/schema';
import { context } from '#src/run/context';
import { root } from '#src/run/scope';
import type { Context, Run, Scope } from '#src/run/scope';

/** The settings that every kind of tool shares. */
export type Options = {
  /** Names it in logs, traces and errors. No two things in an app can share one. */
  readonly id: string;
  /** What people see, for example in an approval or a drawing. */
  readonly name: string;
  /** Tells people and models what it does and when to use it. */
  readonly description: string;
  /**
   * Runs again after an error, up to `max` more times, waiting `delay` milliseconds before each.
   * Finished steps of the tool, agent or workflow are kept, so only the rest is repeated.
   * An error whose `isRetryable` is false is not retried. If the server of a model asks to wait
   * longer than `delay`, with a `retry-after` header, that counts, up to one minute.
   */
  readonly retry?: { readonly max: number; readonly delay?: number };
  /** Milliseconds after which a run is aborted and rejects. */
  readonly timeout?: number;
  /**
   * Lets an agent go on while this runs. The model learns at once that it has started, and gets the
   * result in a later message. The agent ends only when it has read all results. Changes nothing
   * for a workflow or an app that runs this.
   */
  readonly background?: boolean;
};

/**
 * Keeps results for `ttl` milliseconds. Runs with the same `key` share a result,
 * so the key must hold everything the result depends on, such as the user.
 */
export type Keep<TInput, TDeps> = {
  readonly ttl: number;
  key(ctx: { input: TInput; deps: TDeps }): string;
};

/** How an agent works, as plain data. What a function decides for each run is missing. */
export type Traits = {
  /** The ids of its models. The first that works is used. */
  readonly models?: readonly string[];
  readonly instructions?: string;
  /** Whether it remembers conversations. */
  readonly memory: boolean;
  /** The ids of its guards, in the order. */
  readonly guards: readonly string[];
  /** The most steps, tokens and dollars of one run. */
  readonly limit: { readonly steps: number; readonly tokens?: number; readonly cost?: number };
  /** The shape of its answer, as JSON Schema, if that is not text. */
  readonly output?: Readonly<Record<string, unknown>>;
};

/** Something with an id, and what it is made of. */
export type Part = {
  readonly id: string;
  readonly parts?: readonly Part[];
  /** How it works, if it is an agent. */
  readonly traits?: Traits;
  /** What it remembers, if it is an agent with a memory. */
  readonly memory?: Pick<Memory, 'check' | 'threads'>;
};

/**
 * A unit of work that declares the dependencies it needs. Create one with the
 * `tool`, `agent` or `workflow` function of a kit.
 *
 * `run` can be called directly, which is how to test a tool with fake deps. A
 * direct call does not validate `input`, ask for approval, retry or time out,
 * and rejects with whatever `run` throws.
 *
 * @example
 * ```ts
 * const data = await user.run({ input: { id: "1" }, deps: { db: fake } });
 * ```
 */
export type Tool<TDeps, TKey extends keyof TDeps, TSchema extends Schema, TData> = {
  readonly input: TSchema;
  readonly needs: readonly TKey[];
  /** The tools and skills it is made of. */
  readonly parts?: readonly Part[];
  /** Whether a person must approve this run. The run pauses until `app.resume` gets `true` or `false`. */
  approve(ctx: {
    input: Out<TSchema>;
    deps: Pick<TDeps, TKey>;
    run: Run;
    signal: AbortSignal;
  }): boolean | Promise<boolean>;
  readonly cache?: Keep<Out<TSchema>, Pick<TDeps, TKey>>;
  /**
   * Turns the result into what a model sees. Without it, the model sees the whole result. Return
   * `attach(data, files)` to let it see pictures too.
   */
  show?(data: TData): unknown;
  run(ctx: { input: Out<TSchema>; deps: Pick<TDeps, TKey>; scope?: Scope }): Promise<TData>;
} & Options;

/**
 * Any tool of a kit. Its input is unknown to whoever holds it, so `run` cannot
 * be called through this type; an app checks the input first.
 */
export type AnyTool<TDeps> = {
  readonly input: Schema;
  readonly needs: readonly (keyof TDeps)[];
  readonly parts?: readonly Part[];
  approve(ctx: {
    input: never;
    deps: TDeps;
    run: Run;
    signal: AbortSignal;
  }): boolean | Promise<boolean>;
  readonly cache?: Keep<never, TDeps>;
  show?(data: never): unknown;
  run(ctx: { input: never; deps: TDeps; scope?: Scope }): Promise<unknown>;
} & Options;

/** When a person must approve a run: always, or when the function returns true. */
export type Approve<TInput, TDeps> =
  | boolean
  | ((ctx: {
      input: TInput;
      deps: TDeps;
      run: Run;
      signal: AbortSignal;
    }) => boolean | Promise<boolean>);

/** What the `tool` function of a kit takes. */
export type Definition<TDeps, TKey extends keyof TDeps, TSchema extends Schema, TData> = {
  /** What it takes, as a schema of Zod or ArkType. A model sees it as JSON Schema. */
  readonly input: TSchema;
  /** The dependencies that `run` gets in `deps`. All others are compile errors there. */
  readonly needs: readonly TKey[];
  /** Asks a person before a run: always, or when the function returns true. */
  readonly approve?: Approve<Out<TSchema>, Pick<TDeps, TKey>>;
  /** Reuses results for a while instead of running again. */
  readonly cache?: Keep<Out<TSchema>, Pick<TDeps, TKey>>;
  /** Turns the result into what a model sees. Without it, the model sees the whole result. */
  show?(data: NoInfer<TData>): unknown;
  /** Does the work. It gets the checked input, its dependencies and the tools of a {@link Context}. */
  run(ctx: { input: Out<TSchema>; deps: Pick<TDeps, TKey> } & Context): Promise<TData>;
} & Options;

export function define<TDeps, TKey extends keyof TDeps, TSchema extends Schema, TData>(
  def: Definition<TDeps, TKey, TSchema, TData>,
): Tool<TDeps, TKey, TSchema, TData> {
  const { approve = false, ...rest } = def;
  return {
    ...rest,
    approve: typeof approve === 'boolean' ? (): boolean => approve : approve,
    run: async ({ input, deps, scope }) =>
      def.run({ input, deps, ...context(def.id, scope ?? root()) }),
  };
}

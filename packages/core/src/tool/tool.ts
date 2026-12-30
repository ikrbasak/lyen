import type { Out, Schema } from '#src/tool/schema';
import { context, root } from '#src/run/scope';
import type { Context, Scope } from '#src/run/scope';

/** The settings that every kind of tool shares. */
export interface Options {
  readonly id: string;
  /** Tells a model what the tool does and when to use it. */
  readonly description?: string;
  /** Asks a person before each run. The run pauses until `app.resume` is given `true` or `false`. */
  readonly approve?: boolean;
  /** Runs again after an error, up to `max` more times, waiting `delay` milliseconds before each. */
  readonly retry?: { readonly max: number; readonly delay?: number };
  /** Milliseconds after which a run is aborted and rejects. */
  readonly timeout?: number;
}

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
export interface Tool<
  TDeps,
  TKey extends keyof TDeps,
  TSchema extends Schema,
  TData,
> extends Options {
  readonly input: TSchema;
  readonly needs: readonly TKey[];
  /** Turns the result into what a model sees. Without it, the model sees the whole result. */
  show?(data: TData): unknown;
  run(ctx: { input: Out<TSchema>; deps: Pick<TDeps, TKey>; scope?: Scope }): Promise<TData>;
}

/** What the `tool` function of a kit takes. */
export interface Definition<
  TDeps,
  TKey extends keyof TDeps,
  TSchema extends Schema,
  TData,
> extends Options {
  readonly input: TSchema;
  readonly needs: readonly TKey[];
  show?(data: NoInfer<TData>): unknown;
  run(ctx: { input: Out<TSchema>; deps: Pick<TDeps, TKey> } & Context): Promise<TData>;
}

export function define<TDeps, TKey extends keyof TDeps, TSchema extends Schema, TData>(
  def: Definition<TDeps, TKey, TSchema, TData>,
): Tool<TDeps, TKey, TSchema, TData> {
  return {
    ...def,
    run: async ({ input, deps, scope }) =>
      def.run({ input, deps, ...context(def.id, scope ?? root()) }),
  };
}

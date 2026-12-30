import type { StandardSchemaV1 } from "@standard-schema/spec";

/**
 * A unit of work that declares the dependencies it needs. Create one with the
 * `tool` function of a kit.
 *
 * `run` can be called directly, which is how to test a tool with fake deps. A
 * direct call does not validate `input`, and rejects with whatever `run` throws.
 *
 * @example
 * ```ts
 * const data = await user.run({ input: { id: "1" }, deps: { db: fake } });
 * ```
 */
export interface Tool<TDeps, TKey extends keyof TDeps, TSchema extends StandardSchemaV1, TData> {
  readonly id: string;
  readonly input: TSchema;
  readonly needs: readonly TKey[];
  run(ctx: {
    input: StandardSchemaV1.InferOutput<TSchema>;
    deps: Pick<TDeps, TKey>;
  }): Promise<TData>;
}

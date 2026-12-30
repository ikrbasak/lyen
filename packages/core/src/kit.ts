import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { Tool } from "./tool.js";

/**
 * The functions that share one set of dependency types. Returned by
 * {@link createKit}.
 *
 * @example
 * ```ts
 * const { tool }: Kit<Deps> = createKit<Deps>();
 * ```
 */
export interface Kit<TDeps> {
  /**
   * Defines a tool. The types of `input` and `deps` come from the schema and
   * from `needs`; using a dependency that is not in `needs` is a compile error.
   *
   * @example
   * ```ts
   * const user = tool({
   *   id: "get-user",
   *   input: z.object({ id: z.string() }),
   *   needs: ["db"],
   *   run: async ({ input, deps }) => find(deps.db, input.id),
   * });
   * ```
   */
  tool: <TKey extends keyof TDeps, TSchema extends StandardSchemaV1, TData>(
    def: Tool<TDeps, TKey, TSchema, TData>,
  ) => Tool<TDeps, TKey, TSchema, TData>;
}

/**
 * Creates the functions for one set of dependency types. It holds no clients
 * and has no side effects, so it is safe to call at the top of a module.
 *
 * @example
 * ```ts
 * type Deps = { db: Pool; redis: Redis };
 * export const { tool } = createKit<Deps>();
 * ```
 */
export function createKit<TDeps>(): Kit<TDeps> {
  return { tool: (def) => def };
}

import { build } from '#src/agent/agent';
import type { Agent, AgentOptions } from '#src/agent/agent';
import { launch } from '#src/app';
import type { App, Needs, Services, Tools } from '#src/app';
import type { Out, Schema } from '#src/tool/schema';
import { define } from '#src/tool/tool';
import type { Definition, Tool } from '#src/tool/tool';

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
  tool: <TKey extends keyof TDeps, TSchema extends Schema, TData>(
    def: Definition<TDeps, TKey, TSchema, TData>,
  ) => Tool<TDeps, TKey, TSchema, TData>;
  /**
   * Defines an agent: a model with instructions that calls tools until it has
   * an answer. An agent is a tool too, so it can be a tool of another agent. It
   * needs what its tools need.
   *
   * @example
   * ```ts
   * const support = agent({
   *   id: "support",
   *   model,
   *   instructions: "Answer questions about users.",
   *   tools: { user },
   * });
   * ```
   */
  agent: <
    TOutput extends Schema = Schema<string>,
    TTools extends Tools<TDeps> = Record<never, never>,
    TKey extends keyof TDeps = never,
  >(
    def: AgentOptions<TDeps, TTools, TKey, TOutput>,
  ) => Agent<TDeps, TKey | Needs<TTools>, Out<TOutput>>;
  /**
   * Starts an app from a set of tools. `deps` must hold exactly what the tools
   * need together; a missing dependency is a compile error. Nothing runs until
   * the app is used.
   *
   * @example
   * ```ts
   * const app = start({ tools: { user }, deps: { db } });
   * ```
   */
  start: <TTools extends Tools<TDeps>>(
    opts: { tools: TTools; deps: Pick<TDeps, Needs<TTools>> } & Services,
  ) => App<TTools>;
}

/**
 * Creates the functions for one set of dependency types. It holds no clients
 * and has no side effects, so it is safe to call at the top of a module.
 *
 * @returns The `tool`, `agent` and `start` functions, typed for `TDeps`.
 *
 * @example
 * ```ts
 * type Deps = { db: Pool; redis: Redis };
 * export const { tool, start } = createKit<Deps>();
 * ```
 */
export function createKit<TDeps>(): Kit<TDeps> {
  return { tool: define, agent: build, start: launch };
}

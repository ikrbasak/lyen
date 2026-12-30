import { build } from '#src/agent/agent';
import type { Agent, AgentOptions } from '#src/agent/agent';
import { launch } from '#src/app';
import type { App, Needs, StartOptions, Tools } from '#src/app';
import type { Out, Schema } from '#src/tool/schema';
import { define } from '#src/tool/tool';
import type { Definition, Tool } from '#src/tool/tool';
import { begin } from '#src/workflow/workflow';
import type { Workflow, WorkflowOptions } from '#src/workflow/workflow';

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
   * Begins a workflow. Add its stages with the methods of the result.
   *
   * @example
   * ```ts
   * const report = workflow({ id: "report", input: z.object({ id: z.string() }) })
   *   .step(user)
   *   .map(({ data }) => `Report for ${data.name}`);
   * ```
   */
  workflow: <TSchema extends Schema>(
    opts: WorkflowOptions<TSchema>,
  ) => Workflow<TDeps, never, TSchema, Out<TSchema>>;
  /**
   * Starts an app from a set of tools. `deps` must hold exactly what the tools
   * need together; a missing dependency is a compile error. Nothing runs until
   * the app is used.
   *
   * @example
   * ```ts
   * const app = start({ tools: { user }, deps: { db }, context: ["session"] });
   * await app.run("user", { id: "1" }, { context: { session } });
   * ```
   */
  start: <TTools extends Tools<TDeps>, TLate extends keyof TDeps = never>(
    opts: StartOptions<TDeps, TTools, TLate>,
  ) => App<TTools, Pick<TDeps, TLate>>;
}

/**
 * Creates the functions for one set of dependency types. It holds no clients
 * and has no side effects, so it is safe to call at the top of a module.
 *
 * @returns The `tool`, `agent`, `workflow` and `start` functions, typed for `TDeps`.
 *
 * @example
 * ```ts
 * type Deps = { db: Pool; redis: Redis };
 * export const { tool, start } = createKit<Deps>();
 * ```
 */
export function createKit<TDeps>(): Kit<TDeps> {
  return { tool: define, agent: build, workflow: begin, start: launch };
}

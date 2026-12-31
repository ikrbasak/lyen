import { build } from '#src/agent/agent';
import type { Agent, AgentOptions } from '#src/agent/options';
import { teach } from '#src/agent/skill';
import type { Skill, SkillOptions, Skills, Taught } from '#src/agent/skill';
import { launch } from '#src/launch';
import type { Topic } from '#src/run/topic';
import type { App } from '#src/app';
import type { Agents, Checked, Given, Merge, StartOptions, Workflows } from '#src/start';
import type { Needs, Tools } from '#src/tool/tools';
import { protect } from '#src/guard/guard';
import type { Guard, GuardOptions, Guards } from '#src/guard/guard';
import type { Out, Schema } from '#src/tool/schema';
import { define } from '#src/tool/tool';
import type { Definition, Tool } from '#src/tool/tool';
import { open } from '#src/workflow/graph';
import type { GraphTool } from '#src/workflow/graph';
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
export type Kit<TDeps> = {
  /**
   * Defines a tool. The types of `input` and `deps` come from the schema and
   * from `needs`; using a dependency that is not in `needs` is a compile error.
   *
   * @example
   * ```ts
   * const user = tool({
   *   id: "get-user",
   *   name: "Find a user",
   *   description: "Finds a user by id",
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
   *   name: "Support",
   *   description: "Answers questions about users",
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
    TSkills extends Skills<TDeps> = Record<never, never>,
    TGuards extends Guards<TDeps> = readonly never[],
  >(
    def: AgentOptions<TDeps, TTools, TKey, TOutput, TSkills, TGuards>,
  ) => Agent<
    TDeps,
    NoInfer<TKey> | Needs<TTools> | Taught<TSkills> | TGuards[number]['needs'][number],
    Out<TOutput>
  >;
  /**
   * Defines a guard: a rule that can block or change the texts that go in and
   * out of an agent. It can use dependencies, like a tool.
   *
   * @example
   * ```ts
   * const banned = guard({
   *   id: "banned",
   *   name: "Banned words",
   *   description: "Blocks words from our list",
   *   on: ["input", "output"],
   *   needs: ["db"],
   *   check: async ({ text, deps }) =>
   *     (await deps.db.banned(text)) ? { block: "A banned word" } : undefined,
   * });
   * ```
   */
  guard: <TKey extends keyof TDeps>(opts: GuardOptions<TDeps, TKey>) => Guard<TDeps, TKey>;
  /**
   * Defines a skill: instructions and tools that an agent loads only when it
   * needs them. Until then the model sees one line about it, so an agent can
   * have many skills and still get a small prompt.
   *
   * @example
   * ```ts
   * const refunds = skill({
   *   id: "refunds",
   *   name: "Refunds",
   *   description: "How to refund an order",
   *   instructions: "Check the order first. Never refund more than was paid.",
   *   tools: { order, refund },
   * });
   * const support = agent({
   *   id: "support",
   *   name: "Support",
   *   description: "Answers questions about orders",
   *   model,
   *   instructions: "Help the customer.",
   *   skills: { refunds },
   * });
   * ```
   */
  skill: <TTools extends Tools<TDeps> = Record<never, never>, TKey extends keyof TDeps = never>(
    opts: SkillOptions<TDeps, TTools, TKey>,
  ) => Skill<TDeps, NoInfer<TKey> | Needs<TTools>>;
  /**
   * Begins a workflow. Add its stages with the methods of the result.
   *
   * @example
   * ```ts
   * const report = workflow({
   *   id: "report",
   *   name: "Report",
   *   description: "Writes a report about a user",
   *   input: z.object({ id: z.string() }),
   * })
   *   .step(user)
   *   .map(({ data }) => `Report for ${data.name}`);
   * ```
   */
  workflow: <TSchema extends Schema>(
    opts: WorkflowOptions<TSchema>,
  ) => Workflow<TDeps, never, TSchema, Out<TSchema>>;
  /**
   * Begins a graph: named tools that each run as soon as the ones they wait for
   * have finished. Use it when work does not follow one line; use `workflow`
   * when it does.
   *
   * @example
   * ```ts
   * const report = graph({
   *   id: "report",
   *   name: "Report",
   *   description: "Mails a user about their orders",
   *   input: z.object({ id: z.string() }),
   * })
   *   .node("user", user, { with: ({ input }) => input })
   *   .node("orders", orders, { with: ({ input }) => input.id })
   *   .node("mail", mail, {
   *     after: ["user", "orders"],
   *     when: ({ results }) => results.orders.length > 0,
   *     with: ({ results }) => ({ to: results.user.mail, orders: results.orders }),
   *   });
   * ```
   */
  graph: <TSchema extends Schema>(
    opts: WorkflowOptions<TSchema>,
  ) => GraphTool<TDeps, never, TSchema, Record<never, never>>;
  /**
   * Defines a kind of event, for `app.send`, `app.on` and `wait`.
   *
   * @example
   * ```ts
   * const paid = topic({
   *   id: "order-paid",
   *   name: "Order paid",
   *   description: "A customer paid an order",
   *   data: z.object({ order: z.string(), total: z.number() }),
   * });
   * ```
   */
  topic: <TSchema extends Schema>(def: Topic<TSchema>) => Topic<TSchema>;
  /**
   * Starts an app from agents, workflows and tools. `deps` must hold exactly
   * what they need together; a missing dependency is a compile error, and so is
   * a name used twice. Throws if two different things have the same `id`. Nothing runs until the app is used.
   *
   * @example
   * ```ts
   * const app = start({
   *   agents: { support },
   *   workflows: { onboard },
   *   tools: { user },
   *   deps: { db },
   *   context: ["session"],
   *   log: pino(),
   * });
   * await app.run("support", "Where is my order?", { context: { session } });
   * ```
   */
  start: <
    TTools extends Tools<TDeps> = Record<never, never>,
    TAgents extends Agents<TDeps> = Record<never, never>,
    TFlows extends Workflows<TDeps> = Record<never, never>,
    TLate extends keyof TDeps = never,
  >(
    opts: StartOptions<TDeps, TTools, TAgents, TFlows, TLate> &
      Given<TDeps, Exclude<Needs<TTools> | Needs<TAgents> | Needs<TFlows>, TLate>> &
      Checked<TTools, TAgents, TFlows>,
  ) => App<NoInfer<Merge<TTools, TAgents, TFlows>>, Pick<TDeps, TLate>>;
};

/**
 * Creates the functions for one set of dependency types. It holds no clients
 * and has no side effects, so it is safe to call at the top of a module. Leave
 * out the type if nothing needs a client.
 *
 * @returns The `tool`, `agent`, `skill`, `guard`, `workflow`, `graph`, `topic` and `start` functions, typed for `TDeps`.
 *
 * @example
 * ```ts
 * type Deps = { db: Pool; redis: Redis };
 * export const { tool, start } = createKit<Deps>();
 * ```
 */
export function createKit<TDeps = Record<never, never>>(): Kit<TDeps> {
  return {
    tool: define,
    agent: build,
    skill: teach,
    guard: protect,
    workflow: begin,
    graph: open,
    topic: (def) => def,
    start: launch,
  };
}

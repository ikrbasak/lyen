import { loop } from '#src/agent/loop';
import type { Plan, Progress, Reply } from '#src/agent/loop';
import type { Model, Settings, ToolSpec } from '#src/agent/model';
import { prompt } from '#src/agent/prompt';
import type { Turns } from '#src/agent/prompt';
import type { Needs, Tools } from '#src/app';
import { details, root } from '#src/run/scope';
import type { Run } from '#src/run/scope';
import type { Bag, Unit } from '#src/tool/exec';
import { json } from '#src/tool/schema';
import type { Out, Schema } from '#src/tool/schema';
import type { Options, Tool } from '#src/tool/tool';

/** What the functions of an agent get. */
export interface Setup<TDeps> {
  readonly input: Turns;
  /** Only the dependencies in the agent's own `needs`. */
  readonly deps: TDeps;
  readonly signal: AbortSignal;
  readonly run: Run;
}

/** A value, or a function that makes it for each run. */
export type Dynamic<TDeps, TValue> = TValue | ((ctx: Setup<TDeps>) => TValue | Promise<TValue>);

/** An agent: a tool that takes a prompt and returns a {@link Reply}. */
export type Agent<TDeps, TKey extends keyof TDeps, TData> = Tool<
  TDeps,
  TKey,
  typeof prompt,
  Reply<TData>
>;

/** What the `agent` function of a kit takes. */
export interface AgentOptions<
  TDeps,
  TTools extends Tools<TDeps>,
  TKey extends keyof TDeps,
  TOutput extends Schema,
> extends Options {
  /** The model. With a list, the next one is used when one fails before it answers. */
  readonly model: Dynamic<Pick<TDeps, TKey>, Model | readonly Model[]>;
  /** What the agent is and how it should behave. */
  readonly instructions: Dynamic<Pick<TDeps, TKey>, string>;
  /** What the model can call: tools, workflows and other agents. */
  readonly tools?: TTools;
  /** What the agent's own functions need. The needs of its tools are added. */
  readonly needs?: readonly TKey[];
  /** The shape of the answer. The model gets another try if it does not fit. */
  readonly output?: TOutput;
  readonly settings?: Settings;
  /** When to give up. 20 steps by default. */
  readonly limit?: { readonly steps?: number; readonly tokens?: number };
  /** Runs before each step, and can change the messages, model or tools for it. */
  readonly plan?: (at: Progress & Setup<Pick<TDeps, TKey>>) => Plan | Promise<Plan>;
  /** Asks a person before a run: always, or when the function returns true. */
  readonly approve?: Dynamic<Pick<TDeps, TKey>, boolean>;
}

const defaults = { steps: 20 } as const;

function isfn<TValue>(
  value: Dynamic<Bag, TValue>,
): value is (ctx: Setup<Bag>) => TValue | Promise<TValue> {
  return typeof value === 'function';
}

async function settle<TValue>(value: Dynamic<Bag, TValue>, ctx: Setup<Bag>): Promise<TValue> {
  return isfn(value) ? value(ctx) : value;
}

function describe(tools: Readonly<Record<string, Unit>>): readonly ToolSpec[] {
  return Object.entries(tools).map(([name, { description, input }]) => ({
    name,
    description,
    input: json(input),
  }));
}

function pick(bag: Bag, keys: readonly string[]): Bag {
  return Object.fromEntries(keys.map((key) => [key, bag[key]]));
}

function islist(value: Model | readonly Model[]): value is readonly Model[] {
  return Array.isArray(value);
}

// Two signatures for the same reason as `launch`: the body treats tools alike.
export function build<
  TDeps,
  TOutput extends Schema,
  TTools extends Tools<TDeps>,
  TKey extends keyof TDeps,
>(
  def: AgentOptions<TDeps, TTools, TKey, TOutput>,
): Agent<TDeps, TKey | Needs<TTools>, Out<TOutput>>;
export function build(
  def: AgentOptions<Bag, Tools<Bag>, string, Schema>,
): Agent<Bag, string, unknown> {
  const { model, instructions, tools = {}, needs = [], output, settings = {}, limit } = def;
  const { id, description, approve = false, retry, timeout, plan } = def;
  const all = new Set([...needs, ...Object.values(tools).flatMap((tool) => tool.needs)]);
  // Made once per agent, and only when it is used.
  const memo: { specs?: readonly ToolSpec[] } = {};
  const agent: Agent<Bag, string, unknown> = {
    id,
    ...(description !== undefined && { description }),
    approve: async ({ input, deps, run, signal }): Promise<boolean> =>
      settle(approve, { input, deps: pick(deps, needs), run, signal }),
    ...(retry && { retry }),
    ...(timeout !== undefined && { timeout }),
    input: prompt,
    needs: [...all],
    show: ({ data }) => data,
    run: async ({ input, deps, scope = root() }) => {
      memo.specs ??= describe(tools);
      const ctx = { input, deps: pick(deps, needs), signal: scope.signal, run: details(scope) };
      const [chosen, system] = await Promise.all([settle(model, ctx), settle(instructions, ctx)]);
      return loop({
        id,
        models: islist(chosen) ? chosen : [chosen],
        system,
        messages: input.messages,
        tools,
        specs: memo.specs,
        output,
        settings,
        limit: { steps: limit?.steps ?? defaults.steps, tokens: limit?.tokens ?? Infinity },
        plan: plan && (async (at): Promise<Plan> => plan({ ...at, ...ctx })),
        deps,
        scope,
      });
    },
  };
  return agent;
}

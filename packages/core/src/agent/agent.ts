import { loop } from '#src/agent/loop';
import type { Plan, Progress, Reply } from '#src/agent/loop';
import type { Model, Settings, ToolSpec } from '#src/agent/model';
import { prompt } from '#src/agent/prompt';
import type { Needs, Tools } from '#src/app';
import { settle } from '#src/agent/setup';
import type { Dynamic, Setup } from '#src/agent/setup';
import { gather, lesson, load, loader } from '#src/agent/skill';
import type { Skills, Taught } from '#src/agent/skill';
import { details, root } from '#src/run/scope';
import type { Bag, Unit } from '#src/tool/exec';
import { json } from '#src/tool/schema';
import type { Out, Schema } from '#src/tool/schema';
import type { Options, Tool } from '#src/tool/tool';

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
  TSkills extends Skills<TDeps> = Record<never, never>,
> extends Options {
  /** The model. With a list, the next one is used when one fails before it answers. */
  readonly model: Dynamic<Pick<TDeps, TKey>, Model | readonly Model[]>;
  /** What the agent is and how it should behave. */
  readonly instructions: Dynamic<Pick<TDeps, TKey>, string>;
  /** What the model can call: tools, workflows and other agents. */
  readonly tools?: TTools;
  /** Know-how with its own tools, which the model loads when it needs it. */
  readonly skills?: TSkills;
  /** What the agent's own functions need. The needs of its tools and skills are added. */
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

function describe(
  tools: Readonly<Record<string, Pick<Unit, 'description' | 'input'>>>,
): readonly ToolSpec[] {
  return Object.entries(tools).map(([name, { description, input }]) => ({
    name,
    description,
    input: json(input),
  }));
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
  TSkills extends Skills<TDeps>,
>(
  def: AgentOptions<TDeps, TTools, TKey, TOutput, TSkills>,
): Agent<TDeps, TKey | Needs<TTools> | Taught<TSkills>, Out<TOutput>>;
export function build(
  def: AgentOptions<Bag, Tools<Bag>, string, Schema, Skills<Bag>>,
): Agent<Bag, string, unknown> {
  const { model, instructions, skills = {}, needs = [], output, settings = {}, limit } = def;
  const { id, description, approve = false, retry, timeout, plan } = def;
  const tools = gather(id, def.tools ?? {}, skills);
  const parts = [...Object.values(tools), ...Object.values(skills)];
  const all = new Set([...needs, ...parts.flatMap((part) => part.needs)]);
  const book = Object.keys(skills).length > 0 ? lesson(skills) : undefined;
  // Made once per agent, and only when it is used.
  const memo: { specs?: readonly ToolSpec[] } = {};
  const agent: Agent<Bag, string, unknown> = {
    id,
    ...(description !== undefined && { description }),
    approve: async ({ input, deps, run, signal }): Promise<boolean> =>
      settle(approve, needs, { input, deps, run, signal }),
    ...(retry && { retry }),
    ...(timeout !== undefined && { timeout }),
    input: prompt,
    needs: [...all],
    show: ({ data }) => data,
    run: async ({ input, deps, scope = root() }) => {
      memo.specs ??= describe(book ? { ...tools, [loader]: book } : tools);
      const ctx = { input, deps, signal: scope.signal, run: details(scope) };
      const [chosen, system] = await Promise.all([
        settle(model, needs, ctx),
        settle(instructions, needs, ctx),
      ]);
      return loop({
        id,
        models: islist(chosen) ? chosen : [chosen],
        system,
        messages: input.messages,
        tools: book ? { ...tools, [loader]: load(skills, book, ctx) } : tools,
        skills,
        specs: memo.specs,
        output,
        settings,
        limit: { steps: limit?.steps ?? defaults.steps, tokens: limit?.tokens ?? Infinity },
        plan:
          plan &&
          (async (at): Promise<Plan> => settle(async (own) => plan({ ...at, ...own }), needs, ctx)),
        deps,
        scope,
      });
    },
  };
  return agent;
}

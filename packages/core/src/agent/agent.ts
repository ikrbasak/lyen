import { loop } from '#src/agent/loop';
import { referee } from '#src/agent/goal';
import { bind } from '#src/agent/hooks';
import type { Plan } from '#src/agent/job';
import type { Agent, AgentOptions } from '#src/agent/options';
import type { Model, ToolSpec } from '#src/agent/model';
import { prompt } from '#src/agent/prompt';
import type { Needs, Tools } from '#src/tool/tools';
import { host } from '#src/agent/hosted';
import { finder, toolbox } from '#src/agent/search';
import { settle } from '#src/agent/setup';
import { gather, lesson, load, loader } from '#src/agent/skill';
import type { Skills, Taught } from '#src/agent/skill';
import { fence } from '#src/guard/guard';
import type { Guards } from '#src/guard/guard';
import type { Remembered } from '#src/memory/memory';
import { details, root } from '#src/run/scope';
import type { Bag, Unit } from '#src/tool/exec';
import { json } from '#src/tool/schema';
import type { Out, Schema } from '#src/tool/schema';

const defaults = { steps: 20 } as const;
const nothing: Remembered = { facts: [], messages: [], tools: {} };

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
  TGuards extends Guards<TDeps>,
>(
  def: AgentOptions<TDeps, TTools, TKey, TOutput, TSkills, TGuards>,
): Agent<
  TDeps,
  TKey | Needs<TTools> | Taught<TSkills> | TGuards[number]['needs'][number],
  Out<TOutput>
>;
export function build(
  def: AgentOptions<Bag, Tools<Bag>, string, Schema, Skills<Bag>, Guards<Bag>>,
): Agent<Bag, string, unknown> {
  const { model, instructions, skills = {}, needs = [], output, settings = {}, limit } = def;
  const { guards = [], memory, id, name, description, approve = false, retry, timeout, plan } = def;
  const own = gather(id, def.tools ?? {}, skills);
  const search = def.search === undefined ? undefined : finder(id, own, skills, def.search);
  const tools = search ? { ...own, [toolbox]: search.tool } : own;
  const book = Object.keys(skills).length > 0 ? lesson(skills) : undefined;
  const hosted = host(id, def.hosted ?? {}, [...Object.keys(tools), ...(book ? [loader] : [])]);
  const parts = [...Object.values(own), ...Object.values(skills)];
  const all = new Set([...needs, ...[...parts, ...guards].flatMap((part) => part.needs)]);
  // Made once per agent, and only when it is used.
  const memo: { specs?: readonly ToolSpec[] } = {};
  const agent: Agent<Bag, string, unknown> = {
    id,
    name,
    parts,
    ...(memory && { memory }),
    description,
    approve: async ({ input, deps, run, signal }): Promise<boolean> =>
      settle(approve, needs, { input, deps, run, signal }),
    ...(retry && { retry }),
    ...(timeout !== undefined && { timeout }),
    ...(def.background === true && { background: true }),
    input: prompt,
    needs: [...all],
    // Another agent must not take a poor answer for a good one.
    show: ({ data, goal }) =>
      goal?.reached === false ? { answer: data, missing: goal.missing } : data,
    run: async ({ input, deps, scope = root() }) => {
      memo.specs ??= describe(book ? { ...tools, [loader]: book } : tools);
      const ctx = { input, deps, signal: scope.signal, run: details(scope) };
      const [chosen, system, known, goal] = await Promise.all([
        settle(model, needs, ctx),
        settle(instructions, needs, ctx),
        memory ? memory.load(input, input.messages, scope) : nothing,
        referee(def.goal, needs, ctx),
      ]);
      const mine = book ? { ...tools, [loader]: load(skills, book, ctx) } : tools;
      return loop({
        id,
        models: islist(chosen) ? chosen : [chosen],
        system: [system, goal ? `Your goal: ${goal.text}` : '', ...known.facts],
        history: known.messages,
        messages: input.messages,
        keep: memory && (async (turn): Promise<void> => memory.save(input, turn, scope)),
        tools: { ...mine, ...known.tools },
        skills,
        search,
        specs: [...memo.specs, ...describe(known.tools)],
        hosted,
        output,
        goal,
        settings,
        limit: {
          steps: limit?.steps ?? defaults.steps,
          tokens: limit?.tokens ?? Infinity,
          cost: limit?.cost ?? Infinity,
        },
        plan:
          plan &&
          (async (at): Promise<Plan> =>
            settle(async (more) => plan({ ...at, ...more }), needs, ctx)),
        deps,
        guards: fence(guards, deps, scope),
        hooks: def.hooks && bind(def.hooks, needs, ctx),
        scope,
      });
    },
  };
  return agent;
}

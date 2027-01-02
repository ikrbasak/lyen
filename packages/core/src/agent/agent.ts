import { describe, outfit } from '#src/agent/extra';
import { isstate } from '#src/agent/crew';
import { loop } from '#src/agent/loop';
import { referee } from '#src/agent/goal';
import { bind } from '#src/agent/hooks';
import type { Plan } from '#src/agent/job';
import type { Agent, AgentOptions } from '#src/agent/options';
import type { Model } from '#src/agent/model';
import { prompt } from '#src/agent/prompt';
import type { Needs, Tools } from '#src/tool/tools';
import { pick, recorder, settle, traits } from '#src/agent/setup';
import { load, loader } from '#src/agent/skill';
import type { Skills, Taught } from '#src/agent/skill';
import { fence } from '#src/guard/guard';
import type { Guards } from '#src/guard/guard';
import type { Remembered } from '#src/memory/memory';
import { details, root } from '#src/run/scope';
import type { Scope } from '#src/run/scope';
import type { Bag } from '#src/tool/exec';
import type { Out, Schema } from '#src/tool/schema';

// What is kept of a run that was stopped must not be stopped too.
function lasting(scope: Scope): Scope {
  return scope.signal.aborted ? { ...scope, signal: new AbortController().signal } : scope;
}

const defaults = { steps: 20 } as const;
const nothing: Remembered = { facts: [], messages: [], tools: {} };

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
  const { own, dress } = outfit(def);
  const parts = [...Object.values(own), ...Object.values(skills)];
  const all = new Set([...needs, ...[...parts, ...guards].flatMap((part) => part.needs)]);
  const agent: Agent<Bag, string, unknown> = {
    id,
    name,
    parts,
    traits: traits(def, defaults.steps),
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
      const ctx = { input, deps, signal: scope.signal, run: details(scope) };
      const { steps, made } = recorder(isstate(scope.state) ? scope.state.made : undefined);
      const [chosen, system, known, goal, gear] = await Promise.all([
        settle(model, needs, ctx),
        typeof instructions === 'string'
          ? instructions
          : instructions({ ...ctx, deps: pick(deps, needs), step: steps('instructions') }),
        memory ? memory.load(input, input.messages, scope) : nothing,
        referee(def.goal, needs, ctx),
        dress(needs, ctx, steps('extra')),
      ]);
      const { tools, book } = gear;
      const mine = book ? { ...tools, [loader]: load(gear.skills, book, ctx) } : tools;
      return loop({
        id,
        models: islist(chosen) ? chosen : [chosen],
        system: [system, goal ? `Your goal: ${goal.text}` : '', ...known.facts],
        history: known.messages,
        messages: input.messages,
        keep: memory && (async (turn): Promise<void> => memory.save(input, turn, lasting(scope))),
        tools: { ...mine, ...known.tools },
        skills: gear.skills,
        search: gear.search,
        hosted: gear.hosted,
        made: made(),
        varied: def.extra !== undefined,
        specs: [...gear.specs(), ...describe(known.tools)],
        output,
        goal,
        compact: def.compact,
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

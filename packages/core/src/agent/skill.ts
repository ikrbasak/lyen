import type { Message } from '#src/agent/message';
import { settle } from '#src/agent/setup';
import type { Dynamic, Setup } from '#src/agent/setup';
import type { Part } from '#src/tool/tool';
import type { Needs, Tools } from '#src/tool/tools';
import type { Bag, Unit } from '#src/tool/exec';
import type { Schema } from '#src/tool/schema';

/**
 * Know-how that an agent loads only when it needs it. Create one with the
 * `skill` function of a kit.
 */
export interface Skill<TDeps, TKey extends keyof TDeps> extends Part {
  /** What people see. */
  readonly name: string;
  /** Tells the model when to load the skill. It always sees this. */
  readonly description: string;
  /** What the model reads once it has loaded the skill. */
  readonly instructions: Dynamic<Pick<TDeps, TKey>, string>;
  /** What the model can call once it has loaded the skill. */
  readonly tools: Tools<TDeps>;
  readonly needs: readonly TKey[];
}

/** Skills by the name the model loads them under. */
export type Skills<TDeps> = Readonly<Record<string, Skill<TDeps, keyof TDeps>>>;

/** The union of the dependency keys that a set of skills needs. */
export type Taught<TSkills extends Skills<never>> = TSkills[keyof TSkills]['needs'][number];

/** What the `skill` function of a kit takes. */
export interface SkillOptions<TDeps, TTools extends Tools<TDeps>, TKey extends keyof TDeps> {
  /** Names it in errors. No two things in an app can share one. */
  readonly id: string;
  /** What people see. */
  readonly name: string;
  /** Tells the model when to load the skill. It always sees this, so keep it short. */
  readonly description: string;
  /** What the model reads once it has loaded the skill. */
  readonly instructions: Dynamic<Pick<TDeps, TKey>, string>;
  /** Tools that the model can call only once it has loaded the skill. */
  readonly tools?: TTools;
  /** What `instructions` needs, if it is a function. The needs of the tools are added. */
  readonly needs?: readonly TKey[];
}

export function teach<TDeps, TTools extends Tools<TDeps>, TKey extends keyof TDeps>(
  opts: SkillOptions<TDeps, TTools, TKey>,
): Skill<TDeps, TKey | Needs<TTools>>;
export function teach(opts: SkillOptions<Bag, Tools<Bag>, string>): Skill<Bag, string> {
  const { id, name, description, instructions, tools = {}, needs = [] } = opts;
  const parts = Object.values(tools);
  const all = new Set([...needs, ...parts.flatMap((tool) => tool.needs)]);
  return { id, name, parts, description, instructions, tools, needs: [...all] };
}

/** The name of the tool that loads a skill. */
export const loader = 'skill';

// Written by hand, because core does not depend on a validator.
function names(skills: Skills<Bag>): Schema<{ name: string }> {
  const list = Object.keys(skills);
  function schema(): Record<string, unknown> {
    return {
      type: 'object',
      properties: { name: { type: 'string', enum: list } },
      required: ['name'],
      additionalProperties: false,
    };
  }
  return {
    '~standard': {
      version: 1,
      vendor: 'lyen',
      validate: (value) =>
        typeof value === 'object' &&
        value !== null &&
        'name' in value &&
        typeof value.name === 'string' &&
        Object.hasOwn(skills, value.name)
          ? { value: { name: value.name } }
          : { issues: [{ message: `Expected the name of a skill: ${list.join(', ')}` }] },
      jsonSchema: { input: schema, output: schema },
    },
  };
}

/** The part of the loading tool that is the same for every run. */
export interface Lesson {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly input: Schema<{ name: string }>;
}

export function lesson(skills: Skills<Bag>): Lesson {
  const list = Object.entries(skills).map(([name, { description }]) => `- ${name}: ${description}`);
  const head = 'Loads a skill: instructions, and often more tools. Load one before work it fits.';
  return {
    id: loader,
    name: 'Load a skill',
    description: [head, ...list].join('\n'),
    input: names(skills),
  };
}

/**
 * Makes the tool that loads a skill in one run.
 *
 * @param skills - The skills of the agent.
 * @param plan - What {@link lesson} returned for them.
 * @param ctx - What the agent's functions get, with all its deps.
 * @returns The tool.
 */
export function load(skills: Skills<Bag>, plan: Lesson, ctx: Setup<Bag>): Unit {
  const tool: Unit = {
    ...plan,
    needs: [],
    approve: () => false,
    run: async ({ input }) => {
      const name = typeof input === 'object' && input !== null && 'name' in input ? input.name : '';
      const skill = skills[String(name)];
      return (
        skill && { skill: name, instructions: await settle(skill.instructions, skill.needs, ctx) }
      );
    },
  };
  return tool;
}

/**
 * Finds the tools that a conversation has unlocked. It reads the messages, so
 * it is right after a pause, a crash, or in a later turn as well.
 *
 * @param skills - The skills of the agent.
 * @param messages - The conversation so far.
 * @returns The names of the tools of skills that are not loaded.
 */
export function locked(
  skills: Skills<Bag>,
  messages: readonly Message[],
): ReadonlyMap<string, string> {
  const left = new Map(Object.entries(skills));
  const open = new Set<string>();
  for (const message of messages) {
    for (const block of message.role === 'tool' ? message.content : []) {
      const { name, failed, data } = block;
      if (
        name === loader &&
        !failed &&
        typeof data === 'object' &&
        data !== null &&
        'skill' in data
      ) {
        const skill = String(data.skill);
        for (const tool of Object.keys(left.get(skill)?.tools ?? {})) {
          open.add(tool);
        }
        left.delete(skill);
      }
    }
  }
  const all = [...left].flatMap(([skill, { tools }]) =>
    Object.keys(tools).map((tool): [string, string] => [tool, skill]),
  );
  // Two skills can share a tool, and one of them is enough to unlock it.
  return new Map(all.filter(([tool]) => !open.has(tool)));
}

/**
 * Puts the tools of an agent and its skills together. Throws if two different
 * tools have the same name, because the model could not tell them apart.
 *
 * @param id - The agent.
 * @param tools - Its own tools.
 * @param skills - Its skills.
 * @returns All tools by name.
 */
export function gather(id: string, tools: Tools<Bag>, skills: Skills<Bag>): Tools<Bag> {
  const all = new Map(Object.entries(tools));
  for (const { tools: more } of Object.values(skills)) {
    for (const [name, tool] of Object.entries(more)) {
      if (name === loader || (all.has(name) && all.get(name) !== tool)) {
        throw new Error(`Agent "${id}" has two tools named "${name}"`);
      }
      all.set(name, tool);
    }
  }
  if (Object.keys(skills).length > 0 && all.has(loader)) {
    throw new Error(`Agent "${id}" has skills, so no tool can be named "${loader}"`);
  }
  return Object.fromEntries(all);
}

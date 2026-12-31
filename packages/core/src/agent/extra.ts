import { host } from '#src/agent/hosted';
import type { HostedSpec, HostedTool, ToolSpec } from '#src/agent/model';
import { finder, toolbox } from '#src/agent/search';
import type { Finder, SearchOptions } from '#src/agent/search';
import { pick } from '#src/agent/setup';
import type { BeginSetup, Setup } from '#src/agent/setup';
import { gather, lesson, loader } from '#src/agent/skill';
import type { Lesson, Skills } from '#src/agent/skill';
import { unique } from '#src/register';
import type { Bag, Unit } from '#src/tool/exec';
import { json } from '#src/tool/schema';
import type { Tools } from '#src/tool/tools';

/**
 * Adds tools and skills to an agent for one run, such as those that a customer
 * has turned on. What they need must be in the agent's own `needs`, so `start`
 * still asks for all of it.
 *
 * It runs when a run begins, and again when it goes on after a pause or a
 * crash. A tool that is gone by then gives the model an error if it was called.
 * If this rejects, so does the run, so catch what the agent can do without.
 * Names and ids must differ from those of the agent's other tools and skills,
 * or the run rejects. Two tools that do different things, for example for two
 * customers, need different ids, because an id is also the key of a `cache`.
 *
 * @example
 * ```ts
 * const support = agent({
 *   ...rest,
 *   tools: { order },
 *   needs: ["shops"],
 *   extra: async ({ input, deps }) => ({ tools: await deps.shops.tools(input.user) }),
 * });
 * ```
 */
export type Extra<TDeps> = (ctx: BeginSetup<TDeps>) => More<TDeps> | Promise<More<TDeps>>;

type More<TDeps> = {
  readonly tools?: Tools<TDeps>;
  readonly skills?: Skills<TDeps>;
};

/** The tools and skills of an agent, ready for a run. */
export type Gear = {
  readonly tools: Tools<Bag>;
  readonly skills: Skills<Bag>;
  readonly search: Finder | undefined;
  readonly book: Lesson | undefined;
  readonly hosted: readonly HostedSpec[];
  readonly specs: () => readonly ToolSpec[];
};

export function describe(
  tools: Readonly<Record<string, Pick<Unit, 'description' | 'input'>>>,
): readonly ToolSpec[] {
  return Object.entries(tools).map(([name, { description, input }]) => ({
    name,
    description,
    input: json(input),
  }));
}

type Base = {
  readonly id: string;
  readonly tools: Tools<Bag>;
  readonly skills: Skills<Bag>;
  readonly search: true | SearchOptions | undefined;
  readonly extra: Extra<Bag> | undefined;
  readonly hosted: Readonly<Record<string, HostedTool>>;
};

/** What an agent can use: always, and in one run. */
export type Outfit = {
  /** Its tools with those of its skills, without what one run adds. */
  readonly own: Tools<Bag>;
  /** Returns the set for one run. */
  readonly dress: (
    needs: readonly string[],
    ctx: Setup<Bag>,
    step: BeginSetup<Bag>['step'],
  ) => Promise<Gear>;
};

/**
 * Prepares the tools and skills of an agent. Throws if two of them share a name.
 *
 * @param def - What the agent was given.
 * @param def.id - The agent.
 * @param def.tools - Its own tools.
 * @param def.skills - Its skills.
 * @param def.search - How it searches its tools.
 * @param def.extra - Adds to them for one run.
 * @param def.hosted - The tools that its provider runs.
 * @returns The set for every run, and a function that adds to it for one run.
 */
export function outfit({ id, tools, skills, search, extra, hosted }: Base): Outfit {
  // Only sets that change need it, to embed each tool once.
  const seek = search === undefined ? undefined : finder(id, search, extra && new Map());

  function equip(all: Tools<Bag>, known: Skills<Bag>): Gear {
    const found = seek?.(all, known);
    const book = Object.keys(known).length > 0 ? lesson(known) : undefined;
    const whole = found ? { ...all, [toolbox]: found.tool } : all;
    // Made once, and only when it is used.
    const memo: { specs?: readonly ToolSpec[] } = {};
    return {
      tools: whole,
      skills: known,
      search: found,
      book,
      hosted: host(id, hosted, [...Object.keys(whole), ...(book ? [loader] : [])]),
      specs: (): readonly ToolSpec[] => {
        memo.specs ??= describe(book ? { ...whole, [loader]: book } : whole);
        return memo.specs;
      },
    };
  }

  const own = gather(id, tools, skills);
  const base = equip(own, skills);

  function join({ tools: more = {}, skills: taught = {} }: More<Bag>): Gear {
    const parts = [...Object.values(more), ...Object.values(taught)];
    if (parts.length === 0) {
      return base;
    }
    const twice = Object.keys(taught).find((name) => Object.hasOwn(skills, name));
    if (twice !== undefined) {
      throw new Error(`Agent "${id}" has two skills named "${twice}"`);
    }
    const clash = Object.keys(more).find(
      (name) => Object.hasOwn(own, name) && own[name] !== more[name],
    );
    if (clash !== undefined) {
      throw new Error(`Agent "${id}" has two tools named "${clash}"`);
    }
    unique([{ id, parts: [...Object.values(own), ...Object.values(skills)] }, ...parts]);
    const all = { ...skills, ...taught };
    return equip(gather(id, { ...own, ...more }, all), all);
  }

  const res: Outfit = {
    own,
    dress: async (needs, ctx, step) => {
      if (!extra) {
        return base;
      }
      return join(await extra({ ...ctx, deps: pick(ctx.deps, needs), step }));
    },
  };
  return res;
}

import type { AgentOptions } from '#src/agent/options';
import type { Turns } from '#src/agent/prompt';
import type { Skills } from '#src/agent/skill';
import type { Guards } from '#src/guard/guard';
import { item } from '#src/run/item';
import type { Context, Run } from '#src/run/scope';
import type { Bag } from '#src/tool/exec';
import { json } from '#src/tool/schema';
import type { Schema } from '#src/tool/schema';
import type { Traits } from '#src/tool/tool';
import type { Tools } from '#src/tool/tools';

/** What the functions of an agent get. */
export type Setup<TDeps> = {
  readonly input: Turns;
  /** Only the dependencies in the agent's own `needs`. */
  readonly deps: TDeps;
  readonly signal: AbortSignal;
  readonly run: Run;
};

/** What a function of an agent gets that runs when a run begins or goes on. */
export type BeginSetup<TDeps> = {
  /**
   * Does some work once per run. When the run goes on after a pause or a crash,
   * it returns the first result again. Use it for a choice that must stay the
   * same, such as a version. The result must be plain data, and the steps must
   * come in the same order each time.
   */
  readonly step: Context['step'];
} & Setup<TDeps>;

/** A value, or a function that makes it for each run. */
export type Dynamic<TDeps, TValue> = TValue | ((ctx: Setup<TDeps>) => TValue | Promise<TValue>);

function isfn<TValue>(
  value: Dynamic<Bag, TValue>,
): value is (ctx: Setup<Bag>) => TValue | Promise<TValue> {
  return typeof value === 'function';
}

export function pick(bag: Bag, keys: readonly string[]): Bag {
  return Object.fromEntries(keys.map((key) => [key, bag[key]]));
}

/**
 * Makes a value for one run.
 *
 * @param value - The value, or the function that makes it.
 * @param needs - The dependencies the function may see.
 * @param ctx - What the function gets, with all deps.
 * @returns The value.
 */
export async function settle<TValue>(
  value: Dynamic<Bag, TValue>,
  needs: readonly string[],
  ctx: Setup<Bag>,
): Promise<TValue> {
  return isfn(value) ? value({ ...ctx, deps: pick(ctx.deps, needs) }) : value;
}

/** What the steps of each function returned, wrapped so that JSON keeps an `undefined` one. */
export type Made = Readonly<Record<string, readonly { readonly value?: unknown }[]>>;

type Done<TData> = { readonly value: TData };

function isdone<TData>(part: unknown): part is Done<TData> {
  return typeof part === 'object' && part !== null;
}

/**
 * Remembers what the steps of an agent's functions returned. Each function has
 * its own list, because they run at the same time.
 *
 * @param old - What was saved when the run stopped.
 * @returns Makes the `step` for a function, and tells what to save, if anything.
 */
export function recorder(old: Made = {}): {
  readonly steps: (name: string) => Context['step'];
  readonly made: () => Made | undefined;
} {
  const all = new Map(Object.entries(old).map(([name, list]) => [name, [...list]]));
  return {
    made: () => (all.size > 0 ? Object.fromEntries(all) : undefined),
    steps: (name) => {
      let next = 0;
      return async <TData>(work: () => Promise<TData>): Promise<TData> => {
        const at = next;
        next += 1;
        const list = all.get(name) ?? [];
        all.set(name, list);
        const part = list[at];
        if (isdone<TData>(part)) {
          return part.value;
        }
        const value = await work();
        list[at] = item({ value });
        return value;
      };
    },
  };
}

type Loose = AgentOptions<Bag, Tools<Bag>, string, Schema, Skills<Bag>, Guards<Bag>>;

// Describes an agent. The shape of its answer is made only when someone asks, because it takes time.
export function traits(def: Loose, steps: number): Traits {
  const { model, instructions, memory, guards = [], limit = {}, output } = def;
  const models = typeof model === 'function' ? undefined : [model].flat();
  const res = {
    ...(models && { models: models.map(({ id }) => id) }),
    ...(typeof instructions === 'string' && { instructions }),
    memory: memory !== undefined,
    guards: guards.map(({ id }) => id),
    limit: { steps, ...limit },
  };
  if (!output) {
    return res;
  }
  return {
    ...res,
    get output(): NonNullable<Traits['output']> {
      return json(output);
    },
  };
}

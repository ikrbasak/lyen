import type { Turns } from '#src/agent/prompt';
import type { Run } from '#src/run/scope';
import type { Bag } from '#src/tool/exec';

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

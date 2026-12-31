import { SuspendedError } from '#src/run/error';
import { item } from '#src/run/item';
import { nest } from '#src/run/nest';
import { automatic } from '#src/run/topic';
import type { Scope } from '#src/run/scope';

type State = {
  /** Finished results by position, wrapped so that JSON keeps an `undefined` one. */
  readonly done: Readonly<Record<string, { readonly value?: unknown }>>;
  /** The progress of unfinished parts by position. */
  readonly open: Readonly<Record<string, unknown>>;
  /** The part that the next answer is for. */
  readonly next?: number | undefined;
};

type Pause = {
  readonly at: number;
  readonly error: SuspendedError;
};

function isstate(value: unknown): value is State {
  return typeof value === 'object' && value !== null && 'done' in value && 'open' in value;
}

/**
 * Forgets some parts, so that they run again.
 *
 * @param state - What {@link many} saved.
 * @param places - The positions of the parts.
 * @returns The progress without them.
 */
export function without(state: unknown, places: readonly number[]): State {
  const { done, open, next }: State = isstate(state) ? state : { done: {}, open: {} };
  const gone = new Set(places.map(String));
  function keep<TPart>(parts: Readonly<Record<string, TPart>>): Readonly<Record<string, TPart>> {
    return Object.fromEntries(Object.entries(parts).filter(([at]) => !gone.has(at)));
  }
  return { done: keep(done), open: keep(open), next: gone.has(String(next)) ? undefined : next };
}

/**
 * Reads what finished parts returned.
 *
 * @param state - What {@link many} saved.
 * @returns A function that gives the result of the part at a position, if it has finished.
 */
export function doneof(state: unknown): (at: number) => unknown {
  const done = isstate(state) ? state.done : {};
  return (at) => done[at]?.value;
}

// Hands out each part once, when all that it waits for is done.
type Queue = {
  readonly first: readonly number[];
  readonly freed: (at: number) => readonly number[];
};

function queue({ count, after = [] }: Plan, done: Readonly<Record<string, unknown>>): Queue {
  const all = Array.from({ length: count }, (_item, at) => at);
  const left = new Set(all.filter((at) => !(at in done)));
  const next = new Map<number, number[]>();
  for (const [at, list] of after.entries()) {
    for (const from of list) {
      next.set(from, [...(next.get(from) ?? []), at]);
    }
  }
  function take(from: readonly number[]): readonly number[] {
    const res = from.filter(
      (at) => left.has(at) && (after[at] ?? []).every((need) => need in done),
    );
    for (const at of res) {
      left.delete(at);
    }
    return res;
  }
  return { first: take(all), freed: (at) => take(next.get(at) ?? []) };
}

/**
 * Chooses the pause of a whole from those of its parts. One that waits for a
 * person comes before one that only sleeps, but the whole still goes on when
 * the first sleep ends.
 *
 * @param errors - The pauses of the parts.
 * @returns The pause to show, and when the whole goes on by itself.
 */
export function leading(errors: readonly SuspendedError[]): {
  readonly first: SuspendedError | undefined;
  readonly until: number | undefined;
} {
  const naps = errors.flatMap(({ until }) => until ?? []);
  return {
    first: errors.find(({ question }) => !automatic(question)) ?? errors[0],
    until: naps.length > 0 ? Math.min(...naps) : undefined,
  };
}

function pause(parts: readonly Pause[], state: State): SuspendedError | undefined {
  const { first: error, until } = leading(parts.map((part) => part.error));
  const first = parts.find((part) => part.error === error);
  if (!first) {
    return undefined;
  }
  const { id, question } = first.error;
  return new SuspendedError({ id, question, until, state: { ...state, next: first.at } });
}

/** How the parts of {@link many} run. */
export type Plan = {
  readonly count: number;
  /** How many may run at once. Only for parts that do not wait for others. */
  readonly limit?: number | undefined;
  /** The positions of the parts that must finish before the one at `at`. */
  readonly after?: readonly (readonly number[])[];
};

type Work = (at: number, scope: Scope, result: (at: number) => unknown) => Promise<unknown>;

/**
 * Runs several parts at the same time, each as soon as the parts it waits for
 * have finished. Finished parts survive a pause. If one fails, the others are
 * aborted, and it waits for them to end; if one pauses, all that can finish
 * without it finish first.
 *
 * @param scope - The scope of the whole.
 * @param plan - How many parts there are, and in which order they may run.
 * @param work - Runs the part at a position. Its last argument reads an earlier result.
 * @returns The results by position.
 */
export async function many(scope: Scope, plan: Plan, work: Work): Promise<readonly unknown[]> {
  const { count, limit = count } = plan;
  const old: State = isstate(scope.state) ? scope.state : { done: {}, open: {} };
  const done: Record<string, { readonly value?: unknown }> = { ...old.done };
  const open: Record<string, unknown> = { ...old.open };
  const paused: Pause[] = [];
  const failed: unknown[] = [];
  const stop = new AbortController();
  const signal = AbortSignal.any([scope.signal, stop.signal]);
  const { first, freed } = queue(plan, done);

  async function one(at: number): Promise<void> {
    if (signal.aborted) {
      failed.push(signal.reason);
      return;
    }
    const inner: Scope = { ...scope, signal, answer: at === old.next ? scope.answer : undefined };
    const saved = open[at] === undefined && at !== old.next ? undefined : { state: open[at] };
    function wrap(state: unknown): State {
      open[at] = state;
      return { done, open };
    }
    try {
      const value = await nest(inner, saved, wrap, async (own) =>
        work(at, own, (from) => done[from]?.value),
      );
      done[at] = item({ value });
      open[at] = undefined;
      await scope.save?.({ done, open });
    } catch (error) {
      if (error instanceof SuspendedError) {
        paused.push({ at, error });
        return;
      }
      failed.push(error);
      stop.abort(error);
      return;
    }
    await Promise.all(freed(at).map(async (next) => one(next)));
  }
  const todo = first.values();
  async function worker(): Promise<void> {
    for (const at of todo) {
      await one(at);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, count) }, async () => worker()));

  if (failed.length > 0) {
    throw failed[0];
  }
  const error = pause(paused, { done, open });
  if (error) {
    throw error;
  }
  return Array.from({ length: count }, (_item, at) => done[at]?.value);
}

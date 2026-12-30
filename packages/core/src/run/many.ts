import { SuspendedError } from '#src/run/error';
import { nest } from '#src/run/nest';
import type { Scope } from '#src/run/scope';

interface State {
  /** Finished results by position. */
  readonly done: Readonly<Record<string, unknown>>;
  /** The progress of unfinished parts by position. */
  readonly open: Readonly<Record<string, unknown>>;
  /** The part that the next answer is for. */
  readonly next: number | undefined;
}

function isstate(value: unknown): value is State {
  return typeof value === 'object' && value !== null && 'done' in value && 'open' in value;
}

/**
 * Runs several parts at the same time. Finished parts survive a pause. If one
 * fails, the others are aborted, and it waits for them to end; if one pauses, the others finish first.
 *
 * @param scope - The scope of the whole.
 * @param size - How many parts there are, and how many may run at once.
 * @param work - Runs the part at a position.
 * @returns The results by position.
 */
export async function many(
  scope: Scope,
  size: { readonly count: number; readonly limit?: number | undefined },
  work: (at: number, scope: Scope) => Promise<unknown>,
): Promise<readonly unknown[]> {
  const old = isstate(scope.state) ? scope.state : { done: {}, open: {}, next: undefined };
  const done: Record<string, unknown> = { ...old.done };
  const open: Record<string, unknown> = { ...old.open };
  const paused: { at: number; error: SuspendedError }[] = [];
  const stop = new AbortController();
  const signal = AbortSignal.any([scope.signal, stop.signal]);
  const todo = Array.from({ length: size.count }, (_item, at) => at).filter((at) => !(at in done));

  async function one(at: number): Promise<void> {
    const inner: Scope = { ...scope, signal, answer: at === old.next ? scope.answer : undefined };
    const saved = open[at] === undefined && at !== old.next ? undefined : { state: open[at] };
    function wrap(state: unknown): State {
      open[at] = state;
      return { done, open, next: undefined };
    }
    try {
      done[at] = await nest(inner, saved, wrap, async (own) => work(at, own));
      open[at] = undefined;
      await scope.save?.({ done, open, next: undefined });
    } catch (error) {
      if (!(error instanceof SuspendedError)) {
        stop.abort(error);
        throw error;
      }
      paused.push({ at, error });
    }
  }
  async function worker(): Promise<void> {
    for (let at = todo.shift(); at !== undefined; at = todo.shift()) {
      signal.throwIfAborted();
      await one(at);
    }
  }
  const workers = Math.min(size.limit ?? todo.length, todo.length);
  const ends = await Promise.allSettled(Array.from({ length: workers }, async () => worker()));
  // Only once all have ended, so that nothing saves progress after a failure.
  if (ends.some(({ status }) => status === 'rejected')) {
    throw signal.reason;
  }

  // A part that waits for a person comes before one that only sleeps.
  const first = paused.find(({ error }) => error.until === undefined) ?? paused[0];
  if (first) {
    const { id, question, until } = first.error;
    const state: State = { done, open, next: first.at };
    throw new SuspendedError({ id, question, until, state });
  }
  return Array.from({ length: size.count }, (_item, at) => done[at]);
}

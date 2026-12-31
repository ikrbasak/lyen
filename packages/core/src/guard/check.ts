import type { Guard, Guards, Side, Verdict } from '#src/guard/guard';
import { GuardError } from '#src/run/error';
import { details } from '#src/run/scope';
import type { Scope } from '#src/run/scope';
import type { Bag } from '#src/tool/exec';

const cfg = { retry: 2 } as const;

/** Thrown when a guard asks for another answer. The loop of an agent handles it. */
export class RetryError extends Error {
  override readonly name = 'RetryError';
  /** The id of the guard. */
  readonly guard: string;
  readonly reason: string;
  /** How often the guard may ask in one run. */
  readonly max: number;

  constructor(guard: string, reason: string, max: number) {
    super(`Guard "${guard}" asked for another answer: ${reason}`);
    this.guard = guard;
    this.reason = reason;
    this.max = max;
  }
}

/** A text to check, and what came right before it. */
export type Text = { readonly on: Side; readonly text: string; readonly before: string };

/** Sends a text through some guards, and returns what they made of it. */
export type Check = (guards: Guards<Bag>, at: Text) => Promise<string>;

type Own = Guard<Bag, string>;
type Answer = ReturnType<Own['check']>;

/**
 * Prepares the checks of one run. A guard that can change the text holds up
 * those after it, because they get its text. One that cannot runs at the same
 * time as those after it, unless it answers at once. Whichever is faster, the
 * first guard in the list that fails decides the error.
 *
 * @param deps - All dependencies of the agent.
 * @param scope - The run.
 * @returns The check.
 */
export function checker(deps: Bag, scope: Scope): Check {
  const run = details(scope);

  function ask(guard: Own, at: Text, own: Scope): Answer {
    const mine = Object.fromEntries(guard.needs.map((key) => [key, deps[key]]));
    return guard.check({ ...at, deps: mine, run, signal: own.signal, scope: own });
  }

  function decide({ id, retry }: Own, { on, text }: Text, res: Verdict): string {
    if (!res || 'text' in res) {
      return res ? res.text : text;
    }
    const reason = 'block' in res ? res.block : res.retry;
    scope.log.warn({ guard: id, run: scope.id, on, reason }, 'Guard blocked');
    throw 'retry' in res && on === 'output'
      ? new RetryError(id, reason, retry?.max ?? cfg.retry)
      : new GuardError(id, on, reason);
  }

  async function together(guards: Guards<Bag>, at: Text): Promise<string> {
    const stops = guards.map(() => new AbortController());
    const running: Promise<string>[] = [];
    const state = { text: at.text, failed: false };

    async function one(place: number, guard: Own, now: Text): Promise<string> {
      const own = [scope.signal, ...stops.slice(place, place + 1).map(({ signal }) => signal)];
      try {
        const res = ask(guard, now, { ...scope, signal: AbortSignal.any(own) });
        // Without a wait, a guard that blocks at once saves the cost of those after it.
        return decide(guard, now, res instanceof Promise ? await res : res);
      } catch (error) {
        state.failed = true;
        // Those before it go on, because one of them may decide the error.
        for (const stop of stops.slice(place + 1)) {
          stop.abort(error);
        }
        throw error;
      }
    }

    for (const [place, guard] of guards.entries()) {
      const work = one(place, guard, { ...at, text: state.text });
      running.push(work);
      const settled = Promise.allSettled([work]);
      if (guard.changes !== false) {
        const [res] = await settled;
        state.text = res.status === 'fulfilled' ? res.value : state.text;
      }
      if (state.failed) {
        break;
      }
    }
    for (const work of running) {
      await work;
    }
    return state.text;
  }

  return async (guards, at) => {
    if (guards.length > 1 && guards.some(({ changes }) => changes === false)) {
      return together(guards, at);
    }
    let { text } = at;
    for (const guard of guards) {
      const now = { ...at, text };
      text = decide(guard, now, await ask(guard, now, scope));
    }
    return text;
  };
}

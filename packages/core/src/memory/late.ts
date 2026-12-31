import { iskept, markof, prefixof } from '#src/memory/keys';
import type { Kept } from '#src/memory/keys';
import type { Entry, Store } from '#src/service/store';

const digits = { time: 18, fraction: 3 } as const;
const cfg = { after: 0.001 } as const;

// Stands after a summary for a turn that began before the summary ends, but was
// saved too late to be in it. `late` is the mark of that turn.
type Late = { readonly late: string };

function islate(value: unknown): value is Late {
  return typeof value === 'object' && value !== null && 'late' in value;
}

export function timeof(time: number): string {
  return time.toFixed(digits.fraction).padStart(digits.time, '0');
}

/**
 * Lets the model see a turn that a summary would hide. The place follows only
 * from the turn and the summary, so doing it twice changes nothing.
 *
 * @param store - Where the conversation is.
 * @param thread - The conversation.
 * @param key - The turn.
 * @param until - The key of the last turn that the summary covers.
 */
export async function expose(
  store: Store,
  thread: string,
  key: string,
  until: string,
): Promise<void> {
  const late = markof(key);
  const time = Number(markof(until).split('/')[0]) + cfg.after;
  const place = timeof(time) + late.slice(late.indexOf('/'));
  await store.set(prefixof(thread) + place, { late } satisfies Late);
}

// The turns after a summary, with those that were late.
export async function resolve(
  store: Store,
  thread: string,
  entries: readonly Entry[],
): Promise<readonly Kept[]> {
  const found = await Promise.all(
    entries.map(async ({ key: place, value }): Promise<readonly Kept[]> => {
      const key = islate(value) ? prefixof(thread) + value.late : place;
      const turn = islate(value) ? await store.get(key) : value;
      return iskept(turn) ? [{ key, place, messages: turn.messages }] : [];
    }),
  );
  return found.flat();
}

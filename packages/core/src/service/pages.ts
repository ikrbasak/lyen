import { wait } from '#src/run/scope';
import type { Entry, Store } from '#src/service/store';

const cfg = { batch: 100 } as const;

/** Which data to remove: only what is older than `age`. */
export type Aged = {
  /** In milliseconds. With 0, everything is old. */
  readonly age: number;
  /** How many entries to read at once. 100 by default. */
  readonly batch?: number;
  /** Stops between two entries. What was removed stays removed. */
  readonly signal?: AbortSignal;
};

/**
 * Turns an age into a time. A wrong one throws, because it could remove too much.
 *
 * @param age - In milliseconds.
 * @returns The time before which data is old.
 */
export function before(age: number): number {
  if (!Number.isFinite(age) || age < 0) {
    throw new Error(`An age is a number of milliseconds from 0 on, not ${age}`);
  }
  // Runs use the finer clock, which can be ahead of the other one or behind it.
  return Math.max(Date.now(), performance.timeOrigin + performance.now()) - age;
}

// Reads many entries, some at a time, in the order of the keys. Between two pages
// it lets others work, because a store can be on the same thread.
export async function* pages(
  store: Store,
  prefix: string,
  opts: Omit<Aged, 'age'> & { readonly after?: string },
): AsyncGenerator<Entry> {
  const { batch = cfg.batch, signal = new AbortController().signal } = opts;
  const first = Math.max(1, batch);
  let { after = '' } = opts;
  for (let more = true; more;) {
    const page = await store.list(prefix, { after, first });
    for (const entry of page) {
      signal.throwIfAborted();
      yield entry;
    }
    after = page.at(-1)?.key ?? after;
    more = page.length >= first;
    await wait(0, signal);
  }
}

import { randomUUIDv7 } from 'node:crypto';
import type { Entry, Store } from '@lyen/core';

const cfg = {
  // Times count back from the year 2286, and always have 13 digits.
  end: 9_999_999_999_999,
  digits: 13,
} as const;

/** Feedback as the store has it: the values are as they were given. */
export type Saved = {
  readonly id: string;
  readonly time: number;
  readonly run: string;
  readonly message?: string;
  readonly score?: number;
  readonly comment?: string;
  readonly by?: string;
  readonly correction?: unknown;
  readonly input?: unknown;
  readonly data?: unknown;
};

/** Where one piece of feedback is in the list. */
export type Spot = Pick<Saved, 'id' | 'time'>;

type Pages = { readonly batch: number; readonly signal?: AbortSignal | undefined };

/** The entries of one {@link Store} that hold feedback. */
export type Inbox = {
  readonly get: (id: string) => Promise<Saved | undefined>;
  /** Writes feedback, in place of what has the same id. */
  readonly put: (item: Saved) => Promise<void>;
  readonly drop: (id: string) => Promise<void>;
  /** All feedback on one run, in no order. */
  readonly of: (run: string) => Promise<readonly Saved[]>;
  /** Reads from the newest on, some at a time. */
  readonly newest: (opts: Pages & { readonly after?: Spot | undefined }) => AsyncIterable<Saved>;
  /** Removes what was written until a time. Returns how many. */
  readonly clean: (until: number, opts: Pages) => Promise<number>;
};

function issaved(value: unknown): value is Saved {
  return typeof value === 'object' && value !== null && 'id' in value && 'run' in value;
}

function back(time: number): string {
  return String(cfg.end - time).padStart(cfg.digits, '0');
}

/**
 * Names feedback. The same person has one id for each answer, so that they can
 * change an opinion.
 *
 * @param item - What it is about, and who gave it.
 * @returns The id. It begins with the run, to find all feedback on it.
 */
export function idof(item: Omit<Saved, 'id' | 'time'>): string {
  const { run, message = '', by } = item;
  const who = by === undefined ? `new-${randomUUIDv7()}` : `by-${encodeURIComponent(by)}`;
  return `${encodeURIComponent(run)}/${encodeURIComponent(message)}/${who}`;
}

/**
 * Keeps feedback in a store, listed by time.
 *
 * @param store - Where it is kept.
 * @param self - The id of the feedback.
 * @returns The entries.
 */
export function inbox(store: Store, self: string): Inbox {
  const root = `feedback/${encodeURIComponent(self)}`;
  const times = `${root}/time/`;

  function place({ id, time }: Spot): string {
    return `${times}${back(time)}/${id}`;
  }

  async function get(id: string): Promise<Saved | undefined> {
    const value = await store.get(`${root}/item/${id}`);
    return issaved(value) ? value : undefined;
  }

  // An entry that does not agree with its feedback is old, for example after a crash.
  async function find({ key, value }: Entry): Promise<Saved | undefined> {
    const item = await get(String(value));
    return item && place(item) === key ? item : undefined;
  }

  async function* pages(from: string, { batch, signal }: Pages): AsyncGenerator<readonly Entry[]> {
    const first = Math.max(1, batch);
    let after = from;
    for (let more = true; more;) {
      signal?.throwIfAborted();
      const page = await store.list(times, { first, after });
      yield page;
      after = page.at(-1)?.key ?? after;
      more = page.length >= first;
    }
  }

  async function* newest({
    after,
    ...opts
  }: Parameters<Inbox['newest']>[0]): AsyncGenerator<Saved> {
    for await (const page of pages(after ? place(after) : '', opts)) {
      const found = await Promise.all(page.map(async (entry) => find(entry)));
      yield* found.filter((item) => item !== undefined);
    }
  }

  const res: Inbox = {
    get,
    newest,
    put: async (item) => {
      const old = await get(item.id);
      // Listed first, so that a crash never hides what was saved.
      await store.set(place(item), item.id);
      await store.set(`${root}/item/${item.id}`, item);
      if (old && old.time !== item.time) {
        await store.delete(place(old));
      }
    },
    drop: async (id) => {
      const old = await get(id);
      await store.delete(`${root}/item/${id}`);
      await (old && store.delete(place(old)));
    },
    of: async (run) => {
      const entries = await store.list(`${root}/item/${encodeURIComponent(run)}/`);
      return entries.map(({ value }) => value).filter((value) => issaved(value));
    },
    clean: async (until, opts) => {
      let count = 0;
      for await (const page of pages(`${times}${back(until)}`, opts)) {
        for (const entry of page) {
          opts.signal?.throwIfAborted();
          const item = await find(entry);
          await (item && store.delete(`${root}/item/${item.id}`));
          await store.delete(entry.key);
          count += item ? 1 : 0;
        }
      }
      return count;
    },
  };
  return res;
}

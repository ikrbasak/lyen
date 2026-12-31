import { pages } from '#src/service/pages';
import type { Aged } from '#src/service/pages';
import type { Logger } from '#src/service/log';
import type { Store } from '#src/service/store';

const cfg = { prefix: 'end/', index: 'old/', digits: 15, page: 100 } as const;

/** What a queued run returned. */
export type End = {
  readonly name: string;
  readonly data?: unknown;
  readonly until: number;
  readonly time?: number;
};

function isend(value: unknown): value is End {
  return typeof value === 'object' && value !== null && 'name' in value && 'until' in value;
}

// Which result an entry of the index is for, and when it was written.
type Index = { readonly id: string; readonly time?: number };

function isindex(value: unknown): value is Index {
  return (
    typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string'
  );
}

function indexed(value: unknown): Index | undefined {
  if (typeof value === 'string') {
    return { id: value };
  }
  return isindex(value) ? value : undefined;
}

/**
 * Removes results that are old or whose time is over.
 *
 * @param place - The store, and how to work.
 * @param before - The time before which a result is old.
 * @returns How many were removed.
 */
export async function removed(
  place: { readonly store: Store } & Omit<Aged, 'age'>,
  before: number,
): Promise<number> {
  const { store } = place;
  let count = 0;
  for await (const { key, value } of pages(store, cfg.index, place)) {
    const { id = '', time = Infinity } = indexed(value) ?? {};
    if (time <= before || Number(key.split('/')[1]) <= Date.now()) {
      const end = await store.get(cfg.prefix + id);
      // A later run with the same id may have a newer result.
      if (isend(end) && ((end.time ?? Infinity) <= before || end.until <= Date.now())) {
        await store.delete(cfg.prefix + id);
        count += 1;
      }
      await store.delete(key);
    }
  }
  return count;
}

/** The results of queued runs, which are kept for a while. */
export type Ends = {
  read(id: string): Promise<End | undefined>;
  /** Never rejects, since the work is done. */
  write(id: string, end: End): Promise<void>;
  /** Removes those whose time is over. */
  clean(): Promise<void>;
};

export function ends(store: Store, log: Logger): Ends {
  const res: Ends = {
    read: async (id) => {
      const value = await store.get(cfg.prefix + id);
      return isend(value) && value.until > Date.now() ? value : undefined;
    },
    write: async (id, end) => {
      const time = String(Math.ceil(end.until)).padStart(cfg.digits, '0');
      try {
        // Sorted by time, so that cleaning reads only what is old.
        const now = Date.now();
        await store.set(`${cfg.index}${time}/${id}`, { id, time: now } satisfies Index);
        await store.set(cfg.prefix + id, { ...end, time: now } satisfies End);
      } catch (error) {
        log.warn({ run: id, err: error }, 'The result could not be kept');
      }
    },
    clean: async () => {
      const list = await store.list(cfg.index, { first: cfg.page });
      const now = Date.now();
      const old = list.filter(({ key }) => Number(key.split('/')[1]) <= now);
      for (const { key, value } of old) {
        // A later run with the same id may have a newer result.
        const id = indexed(value)?.id;
        if (id !== undefined && !(await res.read(id))) {
          await store.delete(cfg.prefix + id);
        }
        await store.delete(key);
      }
      if (old.length === cfg.page) {
        await res.clean();
      }
    },
  };
  return res;
}

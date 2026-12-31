import type { Logger } from '#src/service/log';
import type { Store } from '#src/service/store';

const cfg = { prefix: 'end/', index: 'old/', digits: 15, page: 100 } as const;

/** What a queued run returned. */
export type End = { readonly name: string; readonly data?: unknown; readonly until: number };

function isend(value: unknown): value is End {
  return typeof value === 'object' && value !== null && 'name' in value && 'until' in value;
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
        await store.set(`${cfg.index}${time}/${id}`, id);
        await store.set(cfg.prefix + id, end);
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
        if (typeof value === 'string' && !(await res.read(value))) {
          await store.delete(cfg.prefix + value);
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

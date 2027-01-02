import { pages } from '#src/service/pages';
import type { Aged } from '#src/service/pages';
import { enc } from '#src/memory/keys';
import type { ThreadInfo } from '#src/memory/threads';
import type { Store } from '#src/service/store';

// Microseconds, counted back from the year 2128, are still exact numbers.
const cfg = { digits: 16, end: 5_000_000_000_000, parts: 1000 } as const;

type Spot = Pick<ThreadInfo, 'user' | 'id' | 'time'>;

/** Where the threads of a store are listed. */
export type List = {
  readonly get: (id: string) => Promise<ThreadInfo | undefined>;
  /** Writes a thread. `old` is what it was before. */
  readonly put: (info: ThreadInfo, old?: ThreadInfo) => Promise<void>;
  /** Reads threads of a user, the last used first. */
  readonly page: (
    user: string | undefined,
    opts: { readonly first: number; readonly after: Omit<Spot, 'user'> | undefined },
  ) => Promise<readonly ThreadInfo[]>;
  /** The ids of all threads of a user. */
  readonly owned: (user: string) => Promise<readonly string[]>;
  /** Reads all threads of all users, some at a time. */
  readonly all: (opts: Omit<Aged, 'age'>) => AsyncIterable<ThreadInfo>;
  /** Reads threads of all users in the order of their keys, after one of them. */
  readonly any: (first: number, after: string | undefined) => Promise<readonly ThreadInfo[]>;
  readonly drop: (id: string) => Promise<void>;
};

function isinfo(value: unknown): value is ThreadInfo {
  return typeof value === 'object' && value !== null && 'id' in value && 'begun' in value;
}

function group(user: string | undefined): string {
  return user === undefined ? 'recent/all/' : `recent/user/${enc(user)}/`;
}

// Later times sort first, so that the store can give the last used threads.
function place({ user, id, time }: Spot): string {
  const back = Math.round((cfg.end - time) * cfg.parts);
  return `${group(user)}${String(back).padStart(cfg.digits, '0')}/${enc(id)}`;
}

export function createList(store: Store): List {
  const get = async (id: string): Promise<ThreadInfo | undefined> => {
    const value = await store.get(`about/${enc(id)}`);
    return isinfo(value) ? value : undefined;
  };

  // An entry that does not agree with its thread is old, for example after a crash.
  async function find(key: string, id: unknown): Promise<readonly ThreadInfo[]> {
    const info = await get(String(id));
    if (info && place(info) === key) {
      return [info];
    }
    await store.delete(key);
    return [];
  }

  async function* all(opts: Omit<Aged, 'age'>): AsyncGenerator<ThreadInfo> {
    for await (const { value } of pages(store, 'about/', opts)) {
      if (isinfo(value)) {
        yield value;
      }
    }
  }

  const res: List = {
    get,
    all,
    put: async (info, old) => {
      const { id, user } = info;
      await store.set(`about/${enc(id)}`, info);
      if (!old && user !== undefined) {
        await store.set(`owner/${enc(user)}/${enc(id)}`, id);
      }
      if (!old || place(old) !== place(info)) {
        await store.set(place(info), id);
        await (old && store.delete(place(old)));
      }
    },
    page: async (user, { first, after }) => {
      const from = after ? { after: place({ ...after, user }) } : {};
      const entries = await store.list(group(user), { ...from, first });
      const found = await Promise.all(entries.map(async ({ key, value }) => find(key, value)));
      return found.flat();
    },
    any: async (first, after) => {
      const from = after === undefined ? {} : { after: `about/${enc(after)}` };
      const entries = await store.list('about/', { ...from, first });
      return entries.map(({ value }) => value).filter((value) => isinfo(value));
    },
    owned: async (user) => {
      const entries = await store.list(`owner/${enc(user)}/`);
      return entries.map(({ value }) => String(value));
    },
    drop: async (id) => {
      const info = await get(id);
      if (info) {
        const { user } = info;
        await store.delete(place(info));
        await store.delete(`about/${enc(id)}`);
        await (user === undefined ? undefined : store.delete(`owner/${enc(user)}/${enc(id)}`));
      }
    },
  };
  return res;
}

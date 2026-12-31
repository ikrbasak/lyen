import type { Store } from '@lyen/core';
import type { Entry } from '#src/entry';

// Keys sort as text, so numbers need the same length. `end` turns the order of times around.
const cfg = { digits: 9, end: 9_999_999_999_999 } as const;

/** A version as it is kept. A deleted entry keeps what it had, so that it can come back. */
export type Saved = Entry & { readonly deleted?: true };

/** Points to an entry, and says when it was added. */
export type Listed = Pick<Entry, 'id' | 'scope'>;

function issaved(value: unknown): value is Saved {
  return (
    typeof value === 'object' &&
    value !== null &&
    'version' in value &&
    typeof value.version === 'number' &&
    'text' in value &&
    typeof value.text === 'string'
  );
}

export function islisted(value: unknown): value is Listed {
  return typeof value === 'object' && value !== null && 'id' in value && 'scope' in value;
}

export function rootof(base: string): string {
  return `knowledge/${encodeURIComponent(base)}`;
}

/** What is known about the first version of an entry. */
export type First = 'none' | 'same' | 'other';

// Says whether two texts are the same, without keeping them.
async function sign({ title, text }: Pick<Entry, 'title' | 'text'>): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([title, text]));
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).toHex();
}

/** The entries of one scope in a store. Every key begins with the scope, so no id leads out of it. */
export type Records = {
  /** Names the scope. Different scopes never share one. */
  readonly shelf: string;
  /** Where the list of entries is. */
  readonly list: string;
  /** Where an entry is in the list, the newest first. */
  readonly place: (entry: Pick<Entry, 'id' | 'begun'>) => string;
  readonly read: (id: string, version: number) => Promise<Saved | undefined>;
  readonly latest: (id: string) => Promise<Saved | undefined>;
  readonly all: (id: string) => Promise<readonly Saved[]>;
  /** Whether an entry was ever added under this id, and with these texts. */
  readonly first: (entry: Pick<Entry, 'id' | 'title' | 'text'>) => Promise<First>;
  /** Removes an old version. Of the first one a mark stays, so that `add` still knows it. */
  readonly fade: (entry: Saved) => Promise<void>;
  /** Writes a version, unless someone else already did. */
  readonly add: (entry: Saved) => Promise<boolean>;
  readonly drop: (id: string, version: number) => Promise<void>;
  readonly clear: (id: string) => Promise<void>;
};

export function records(store: Store, base: string, scope: Entry['scope']): Records {
  const names = Object.entries(scope)
    .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
    .toSorted()
    .join('&');
  const root = rootof(base);
  const list = `${root}/list/${names}/`;

  function home(id: string): string {
    return `${root}/text/${names}/${encodeURIComponent(id)}/`;
  }
  function keyof(id: string, version: number): string {
    return `${home(id)}${String(version).padStart(cfg.digits, '0')}`;
  }

  const res: Records = {
    shelf: `${root}/${names}`,
    list,
    place: ({ id, begun }) => {
      const time = String(cfg.end - begun).padStart(String(cfg.end).length, '0');
      return `${list}${time}/${encodeURIComponent(id)}`;
    },
    read: async (id, version) => {
      const value = await store.get(keyof(id, version));
      return issaved(value) ? value : undefined;
    },
    latest: async (id) => {
      const [entry] = await store.list(home(id), { last: 1 });
      return issaved(entry?.value) ? entry.value : undefined;
    },
    all: async (id) => {
      const entries = await store.list(home(id));
      return entries.map(({ value }) => value).filter((value) => issaved(value));
    },
    first: async ({ id, title, text }) => {
      const value = await store.get(keyof(id, 1));
      if (issaved(value)) {
        return value.title === title && value.text === text ? 'same' : 'other';
      }
      if (typeof value !== 'object' || value === null || !('sign' in value)) {
        return 'none';
      }
      return value.sign === (await sign({ title, text })) ? 'same' : 'other';
    },
    fade: async (entry) => {
      const { id, version } = entry;
      if (version > 1) {
        await res.drop(id, version);
        return;
      }
      await store.set(keyof(id, 1), { sign: await sign(entry) });
      if (!(await res.latest(id))) {
        // Someone called `forget` in the meantime.
        await res.drop(id, 1);
      }
    },
    add: async (entry) => store.add(keyof(entry.id, entry.version), entry),
    drop: async (id, version) => store.delete(keyof(id, version)),
    clear: async (id) => store.clear(home(id)),
  };
  return res;
}

import type { Store } from '@lyen/core';
import { isdata } from '#src/data';
import type { Session } from '#src/options';

const cfg = { page: 500 } as const;

/** What is kept about a session, next to what was said in it. */
export type Entry = {
  readonly cwd: string;
  /** The beginning of the first message. */
  readonly title?: string;
  /** When something was last said, in milliseconds since 1970. */
  readonly time: number;
  /** The run that works on the last message, or was cut off. */
  readonly run?: string;
  /** Whether that run waits for an answer, which the next message is, and for which question. */
  readonly question?: { readonly value: unknown };
};

/** A session with its id. */
export type Listed = Entry & Pick<Session, 'id'>;

/** The sessions of one person. */
export type Book = {
  readonly get: (id: string) => Promise<Entry | undefined>;
  readonly set: (id: string, entry: Entry) => Promise<void>;
  readonly all: () => Promise<readonly Listed[]>;
  /** The conversation of a session, and its person, as the memory knows them. */
  readonly talk: (id: string) => { readonly thread: string; readonly user: string };
};

function isentry(value: unknown): value is Entry {
  return isdata(value) && 'cwd' in value && 'time' in value;
}

export function createBook(store: Store, server: string, user: string): Book {
  // The person is part of each key, so nobody finds the sessions of someone else.
  const owner = `acp/${encodeURIComponent(server)}/${encodeURIComponent(user)}`;
  const root = `${owner}/`;
  return {
    get: async (id): Promise<Entry | undefined> => {
      const value = await store.get(root + encodeURIComponent(id));
      return isentry(value) ? value : undefined;
    },
    set: async (id, entry) => store.set(root + encodeURIComponent(id), entry),
    all: async (): Promise<readonly Listed[]> => {
      const res: Listed[] = [];
      let after = root;
      for (;;) {
        const page = await store.list(root, { after, first: cfg.page });
        const last = page.at(-1);
        if (!last) {
          return res.toSorted((one, two) => two.time - one.time || (one.id < two.id ? -1 : 1));
        }
        after = last.key;
        for (const { key, value } of page) {
          if (isentry(value)) {
            res.push({ ...value, id: decodeURIComponent(key.slice(root.length)) });
          }
        }
      }
    },
    talk: (id) => ({ thread: `${root}${encodeURIComponent(id)}`, user: owner }),
  };
}

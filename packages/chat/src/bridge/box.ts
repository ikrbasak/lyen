import type { Store } from '@lyen/core';
import { isdata, text } from '#src/data';
import type { Click, Incoming, Place } from '#src/platform';

const cfg = { digits: 24, page: 500 } as const;

/** Something that arrived and is not dealt with yet. */
export type Item<TArrival = Incoming | Click> = {
  readonly key: string;
  readonly arrival: TArrival;
  /** The conversation, as the app calls it. */
  readonly thread: string;
  readonly place: Place;
  /** When it arrived. */
  readonly time: number;
  /** Whether it is not for the agent, and only counts if it answers the open question. */
  readonly only?: boolean;
};

const enc = encodeURIComponent;

export function rootof(chat: string): string {
  return `chat/${enc(chat)}/`;
}

function isitem(value: unknown): value is Omit<Item, 'key'> {
  return isdata(value) && 'arrival' in value && 'thread' in value;
}

/** What a chat keeps about messages. */
export type Box = {
  /** Saves what arrived, unless it is there or was dealt with. */
  readonly keep: (item: Omit<Item, 'key'>) => Promise<void>;
  /** All that waits, or what waits in one conversation, in the order of the platform. */
  readonly list: (thread?: string) => Promise<readonly Item[]>;
  /** Whether an item is dealt with. One can be saved again just when it is, or stay after a crash. */
  readonly done: (item: Item) => Promise<boolean>;
  /** Notes that an item is dealt with, so that it is not taken again. */
  readonly finish: (item: Item) => Promise<void>;
  readonly prune: (age: number) => Promise<number>;
};

// Removes notes up to a time, a page at a time.
async function forget(store: Store, prefix: string, until: number): Promise<number> {
  let after = prefix;
  let count = 0;
  for (;;) {
    const page = await store.list(prefix, { after, first: cfg.page });
    for (const { key, value } of page) {
      if (isdata(value) && Number(value.time) <= until) {
        await store.delete(key);
        count += 1;
      }
    }
    const last = page.at(-1);
    if (!last) {
      return count;
    }
    after = last.key;
  }
}

// Removes what a crash left behind. All that is in use belongs to a message that still waits, so it
// must be read before those messages are.
async function tidy(store: Store, root: string): Promise<void> {
  const lists = await Promise.all(['out/', 'ask/'].map(async (name) => store.list(root + name)));
  const items = await store.list(`${root}in/`);
  const used = new Set(items.map(({ value }) => text(value, 'thread')));
  for (const { key, value } of lists.flat()) {
    if (!used.has(text(value, 'thread'))) {
      await store.delete(key);
    }
  }
}

export function createBox(store: Store, chat: string): Box {
  const root = rootof(chat);
  function donekey({ thread, arrival }: Omit<Item, 'key'>): string {
    return `${root}done/${enc(thread)}/${enc(arrival.id)}`;
  }
  const res: Box = {
    keep: async (item) => {
      if ((await store.get(donekey(item))) === undefined) {
        const { id } = item.arrival;
        const time = item.arrival.type === 'message' ? item.arrival.time : undefined;
        const place = [...(time === undefined ? [] : [time]), id]
          .map((part) => enc(part.padStart(cfg.digits, '0')))
          .join('-');
        await store.add(`${root}in/${enc(item.thread)}/${place}`, item);
      }
    },
    list: async (thread) => {
      const prefix = `${root}in/${thread === undefined ? '' : `${enc(thread)}/`}`;
      const all = await store.list(prefix);
      return all.flatMap(({ key, value }) => (isitem(value) ? [{ ...value, key }] : []));
    },
    done: async (item) => (await store.get(donekey(item))) !== undefined,
    finish: async (item) => {
      await store.set(donekey(item), { time: Date.now() });
      await store.delete(item.key);
    },
    prune: async (age) => {
      await tidy(store, root);
      return forget(store, `${root}done/`, Date.now() - age);
    },
  };
  return res;
}

import { rootof } from '#src/bridge/box';
import type { Desk } from '#src/bridge/desk';
import { isdata } from '#src/data';

/** Which messages were written for one run or question. */
export type Sheet = {
  /** The conversation. */
  readonly thread: string;
  /** The ids of the messages, for each text. */
  readonly posts: readonly (readonly string[])[];
  /** The one that is being written. After a crash, nobody knows whether it was. */
  readonly open?: { readonly key: string; readonly since: number } | undefined;
};

function issheet(value: unknown): value is Sheet {
  return isdata(value) && Array.isArray(value.posts);
}

/** A sheet in the store, which is read once. Only one process at a time may use it. */
export type Paper = {
  readonly load: () => Promise<Sheet>;
  readonly save: (sheet: Sheet) => Promise<void>;
  readonly drop: () => Promise<void>;
};

export function createPaper(
  { store, id: chat }: Pick<Desk, 'store' | 'id'>,
  { id, thread }: { readonly id: string; readonly thread: string },
): Paper {
  const path = `${rootof(chat)}out/${encodeURIComponent(id)}`;
  const now: { sheet?: Sheet } = {};
  const res: Paper = {
    load: async () => {
      const saved = now.sheet ?? (await store.get(path));
      now.sheet = issheet(saved) ? saved : { thread, posts: [] };
      return now.sheet;
    },
    save: async (sheet) => {
      now.sheet = sheet;
      await store.set(path, sheet);
    },
    drop: async () => {
      delete now.sheet;
      await store.delete(path);
    },
  };
  return res;
}

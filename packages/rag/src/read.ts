import type { Entry, EntryVersion } from '#src/entry';
import { islisted } from '#src/record';
import type { Saved } from '#src/record';
import type { Hit } from '#src/search';
import type { Knowledge, Place } from '#src/shelf';

const cfg = { top: 5, first: 50, wider: 2 } as const;

function brief({ version, title, by, time, deleted }: Saved): EntryVersion {
  return { version, title, by, time, ...(deleted && { deleted }) };
}

export function live(entry: Saved | undefined): Entry | undefined {
  return entry?.deleted ? undefined : entry;
}

// An entry can be cut into several pieces, and the first hit is the best.
function pick(hits: readonly Hit[]): ReadonlyMap<string, Hit> {
  const best = new Map<string, Hit>();
  for (const hit of hits) {
    const id = String(hit.data.entry);
    best.set(id, best.get(id) ?? hit);
  }
  return best;
}

type Reader = Pick<Knowledge, 'get' | 'list' | 'versions' | 'find'>;

export function reader({ book, store, search }: Place): Reader {
  const res: Reader = {
    get: async (id, { version } = {}) =>
      live(await (version === undefined ? book.latest(id) : book.read(id, version))),
    list: async ({ first: count = cfg.first, after } = {}) => {
      const entries: Entry[] = [];
      let last = after ? book.place(after) : '';
      for (let more = true; more && entries.length < count;) {
        const places = await store.list(book.list, { first: count, after: last });
        const found = await Promise.all(
          places.map(async ({ key, value }) => {
            const entry = islisted(value) ? live(await book.latest(value.id)) : undefined;
            return entry && book.place(entry) === key ? [entry] : [];
          }),
        );
        entries.push(...found.flat());
        last = places.at(-1)?.key ?? last;
        more = places.length === count;
      }
      return entries.slice(0, count);
    },
    versions: async (id) => {
      const all = await book.all(id);
      return all.map((entry) => brief(entry));
    },
    find: async (query, { top = cfg.top, ...opts } = {}) => {
      const where = { shelf: book.shelf };
      const hits = await search.find(query.trim(), { ...opts, top: top * cfg.wider, where });
      const best = [...pick(hits)];
      const found = await Promise.all(
        best.map(async ([id, { text: piece, score, data }]) => {
          // Read from the store, so the index can neither show another scope nor an old text.
          const entry = live(await book.latest(id));
          return entry && entry.version === data.version ? [{ ...entry, piece, score }] : [];
        }),
      );
      return found.flat().slice(0, top);
    },
  };
  return res;
}

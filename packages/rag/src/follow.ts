import type { Entry } from '#src/entry';
import type { Records } from '#src/record';
import type { Search } from '#src/search';

export function docof({ shelf }: Pick<Records, 'shelf'>, id: string): string {
  return `${shelf}/${encodeURIComponent(id)}`;
}

/**
 * Makes the search agree with the store for one entry. If the entry changes in
 * the meantime, it goes on until both agree, so that of two writers the last
 * one to finish leaves the newest version.
 *
 * @param search - The index.
 * @param book - The entries of the scope.
 * @param entry - The id of the entry, and a signal to stop.
 */
export async function follow(
  search: Search,
  book: Records,
  entry: Pick<Entry, 'id'> & { readonly signal?: AbortSignal | undefined },
): Promise<void> {
  const { id, signal } = entry;
  const doc = docof(book, id);
  let now = await book.latest(id);
  for (;;) {
    if (now && !now.deleted) {
      const { title, text, version } = now;
      const data = { shelf: book.shelf, entry: id, version };
      await search.add([{ id: doc, text: `${title}\n\n${text}`, data }], signal ? { signal } : {});
    } else {
      await search.delete(doc);
    }
    const next = await book.latest(id);
    if (next?.version === now?.version) {
      return;
    }
    now = next;
  }
}

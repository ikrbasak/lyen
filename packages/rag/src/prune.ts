import type { Aged, Store } from '@lyen/core';
import { islisted, records, rootof } from '#src/record';
import type { Listed, Records } from '#src/record';
import type { Common } from '#src/shelf';
import { writer } from '#src/write';

const cfg = { batch: 100 } as const;

async function* places(
  store: Store,
  base: string,
  { batch = cfg.batch, signal }: Omit<Aged, 'age'>,
): AsyncGenerator<Listed> {
  const first = Math.max(1, batch);
  let after = '';
  for (let more = true; more;) {
    const page = await store.list(`${rootof(base)}/list/`, { first, after });
    for (const { value } of page) {
      signal?.throwIfAborted();
      if (islisted(value)) {
        yield value;
      }
    }
    after = page.at(-1)?.key ?? after;
    more = page.length >= first;
  }
}

// A version is history from the moment that the next one was written.
async function trim(book: Records, id: string, before: number): Promise<number> {
  const all = await book.all(id);
  const old = all.filter((_entry, at) => (all[at + 1]?.time ?? Infinity) <= before);
  for (const entry of old) {
    await book.fade(entry);
  }
  return old.length;
}

/**
 * Removes old versions, and entries that were deleted long ago.
 *
 * @param common - The knowledge base.
 * @param opts - How old, and how to work.
 * @returns How many versions were removed.
 */
export async function prune(common: Common, opts: Aged): Promise<number> {
  const { base, store } = common;
  const { age } = opts;
  if (!Number.isFinite(age) || age < 0) {
    throw new Error(`An age is a number of milliseconds from 0 on, not ${age}`);
  }
  const before = Date.now() - age;
  let count = 0;
  for await (const { id, scope } of places(store, base, opts)) {
    const book = records(store, base, scope);
    const last = await book.latest(id);
    if (last?.deleted && last.time <= before) {
      const all = await book.all(id);
      await writer({ ...common, book, scope, by: {} }).forget(id);
      count += all.length;
    } else {
      count += await trim(book, id, before);
    }
  }
  return count;
}

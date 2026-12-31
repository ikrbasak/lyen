import { randomUUIDv7 } from 'node:crypto';
import { NotFoundError } from '@lyen/core';
import { ConflictError } from '#src/entry';
import type { Entry } from '#src/entry';
import { docof, follow } from '#src/follow';
import { live } from '#src/read';
import type { Saved } from '#src/record';
import type { Knowledge, Place, WriteOptions, Written } from '#src/shelf';

const cfg = { title: 200 } as const;

type Texts = Pick<Entry, 'title' | 'text'>;

function check({ title, text }: Texts, size: number): Texts {
  if (title.trim() === '' || text.trim() === '') {
    throw new Error('An entry needs a title and a text');
  }
  if (title.length > cfg.title || text.length > size) {
    throw new Error(
      `An entry can have ${cfg.title} characters in its title and ${size} in its text`,
    );
  }
  return { title, text };
}

// The store has the entry already, so a failure here must not look as if nothing was written.
async function publish(
  { base, book, search, log }: Place,
  entry: Entry,
  signal: AbortSignal | undefined,
): Promise<Written> {
  const { id } = entry;
  try {
    await follow(search, book, { id, signal });
    return { ...entry, indexed: true };
  } catch (error) {
    log?.warn({ knowledge: base, entry: id, err: error }, 'Indexing an entry failed');
    return { ...entry, indexed: false };
  }
}

type Edit = {
  readonly id: string;
  readonly version: number;
  /** Also for a deleted entry, which `restore` brings back. */
  readonly gone?: true;
  readonly make: (old: Saved) => Texts & Pick<Saved, 'deleted'>;
};

async function edit(
  place: Place,
  { id, version, gone, make }: Edit,
  { by, signal }: WriteOptions = {},
): Promise<Written> {
  const { book, scope } = place;
  signal?.throwIfAborted();
  const old = await book.latest(id);
  if (!old || (old.deleted && !gone)) {
    throw new NotFoundError('entry', id);
  }
  const { begun } = old;
  const own = { by: { ...place.by, ...by }, time: Date.now(), begun, scope };
  const entry: Saved = { id, version: version + 1, ...make(old), ...own };
  // Only one writer can add the next version.
  if (old.version !== version || !(await book.add(entry))) {
    const now = await book.latest(id);
    throw new ConflictError(id, now?.version ?? old.version);
  }
  if (!(await book.read(id, version))) {
    // Someone called `forget` in the meantime, which must win.
    await book.drop(id, entry.version);
    throw new NotFoundError('entry', id);
  }
  return publish(place, entry, signal);
}

async function add(
  place: Place,
  { id = randomUUIDv7(), ...texts }: Parameters<Knowledge['add']>[0],
  { by, signal }: WriteOptions = {},
): Promise<Written> {
  const { book, store, scope } = place;
  const { title, text } = check(texts, place.size);
  signal?.throwIfAborted();
  const time = Date.now();
  const own = { by: { ...place.by, ...by }, time, begun: time, scope };
  const entry: Entry = { id, version: 1, title, text, ...own };
  if ((await book.first(entry)) === 'none') {
    // Listed first. A place without its entry is skipped, but an entry without a place is lost.
    await store.set(book.place(entry), { id, scope });
    if (await book.add(entry)) {
      return publish(place, entry, signal);
    }
  }
  const [first, now] = await Promise.all([book.first(entry), book.latest(id)]);
  if (!now || now.deleted || first !== 'same') {
    throw new ConflictError(id, now?.version ?? 1);
  }
  return publish(place, now, signal);
}

function bury({ title, text }: Saved): Texts & Pick<Saved, 'deleted'> {
  return { title, text, deleted: true };
}

type Writer = Pick<Knowledge, 'add' | 'change' | 'restore' | 'delete' | 'forget'>;

export function writer(place: Place): Writer {
  const { book, store, search, size } = place;
  const res: Writer = {
    add: async (entry, opts) => add(place, entry, opts),
    change: async (id, { version, title, text }, opts) => {
      const make: Edit['make'] = (old) =>
        check({ title: title ?? old.title, text: text ?? old.text }, size);
      return edit(place, { id, version, make }, opts);
    },
    restore: async (id, { version, to }, opts) => {
      const old = live(await book.read(id, to));
      if (!old) {
        throw new NotFoundError('entry', `${id}, version ${to}`);
      }
      const { title, text } = old;
      return edit(place, { id, version, gone: true, make: () => ({ title, text }) }, opts);
    },
    delete: async (id, { version }, opts) => {
      const gone = await edit(place, { id, version, make: bury }, opts);
      return gone.version;
    },
    forget: async (id) => {
      const old = await book.latest(id);
      // First, so that a failure leaves an entry that can be forgotten again.
      await search.delete(docof(book, id));
      await book.clear(id);
      if (old) {
        await store.delete(book.place(old));
      }
      // Someone may have indexed it while it was removed.
      await follow(search, book, { id });
    },
  };
  return res;
}

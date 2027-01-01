import { createKeywords, createStore } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import { createKnowledge, createSearch } from '#src/index';
import type { Search } from '#src/index';

const about = { id: 'lessons', name: 'Lessons', description: 'What was learned' };
const refunds = { title: 'Refunds', text: 'They take 5 days.' };

function index(): Search {
  return createSearch({ keywords: createKeywords() });
}

describe('an index that follows the store', () => {
  test('a write is kept when indexing fails, and says so', async () => {
    const search = index();
    const add = vi.fn<Search['add']>(async (docs, opts) => search.add(docs, opts));
    const base = createKnowledge({
      ...about,
      store: createStore(),
      search: { ...search, add },
      scope: [],
    });
    const all = base.within({});
    add.mockRejectedValueOnce(new Error('offline'));
    const entry = await all.add(refunds);

    expect(entry).toHaveProperty('indexed', false);
    await expect(all.get(entry.id)).resolves.toMatchObject(refunds);
    await expect(all.find('refunds')).resolves.toStrictEqual([]);
    await expect(base.rebuild()).resolves.toBe(1);
    await expect(all.find('refunds')).resolves.toHaveLength(1);

    add.mockRejectedValueOnce(new Error('offline'));
    await all.change(entry.id, { version: 1, text: 'They take a week.' });

    // The old text is wrong now, so it must not be found.
    await expect(all.find('days')).resolves.toStrictEqual([]);

    const next = await all.change(entry.id, { version: 2, text: 'They take a month.' });

    expect(next).toHaveProperty('indexed', true);
    await expect(all.find('month')).resolves.toHaveLength(1);
  });

  test('fills an empty index with every scope, but nothing deleted', async () => {
    const store = createStore();
    const old = createKnowledge({ ...about, store, search: index(), scope: ['team'] });
    const teams = Array.from({ length: 45 }, (_item, at) => `team ${at}`);
    for (const team of teams) {
      await old.within({ team }).add({ ...refunds, id: 'refunds' });
    }
    await old.within({ team: 'team 7' }).delete('refunds', { version: 1 });
    const fresh = createKnowledge({ ...about, store, search: index(), scope: ['team'] });
    await fresh.rebuild();
    const found = await Promise.all(
      teams.map(async (team) => fresh.within({ team }).find('refunds')),
    );

    expect(found.flat()).toHaveLength(44);
    expect(found[7]).toStrictEqual([]);
  });

  test('rejects if the index fails or it is aborted, and can run again', async () => {
    const store = createStore();
    const search = index();
    const add = vi.fn<Search['add']>(async (docs, opts) => search.add(docs, opts));
    const base = createKnowledge({ ...about, store, search: { ...search, add }, scope: [] });
    await base.within({}).add(refunds);
    add.mockRejectedValueOnce(new Error('offline'));

    await expect(base.rebuild()).rejects.toThrow('offline');
    await expect(base.rebuild({ signal: AbortSignal.abort() })).rejects.toThrow('aborted');
    await expect(base.rebuild()).resolves.toBe(1);
  });

  test('a slow writer does not leave an old version in the index', async () => {
    const store = createStore();
    const search = index();
    const held = Promise.withResolvers<boolean>();
    const add = vi.fn<Search['add']>(async (docs, opts) => search.add(docs, opts));
    const base = createKnowledge({ ...about, store, search: { ...search, add }, scope: [] });
    const all = base.within({});
    const { id } = await all.add(refunds);
    add.mockImplementationOnce(async (docs, opts) => {
      await held.promise;
      await search.add(docs, opts);
    });
    const slow = all.change(id, { version: 1, text: 'They take a week.' });
    await vi.waitFor(async () => {
      await expect(all.versions(id)).resolves.toHaveLength(2);
      expect(add).toHaveBeenCalledTimes(2);
    });
    await all.change(id, { version: 2, text: 'They take a month.' });
    held.resolve(true);
    await slow;

    await expect(all.find('week')).resolves.toStrictEqual([]);
    await expect(all.find('month')).resolves.toMatchObject([{ version: 3 }]);
  });

  test('forgetting rejects if the index fails, and can be repeated', async () => {
    const store = createStore();
    const search = index();
    const drop = vi.fn<Search['delete']>(async (id) => search.delete(id));
    const base = createKnowledge({
      ...about,
      store,
      search: { ...search, delete: drop },
      scope: [],
    });
    const all = base.within({});
    const { id } = await all.add(refunds);
    drop.mockRejectedValueOnce(new Error('offline'));

    await expect(all.forget(id)).rejects.toThrow('offline');

    await all.forget(id);

    await expect(store.list('')).resolves.toStrictEqual([]);
    await expect(all.find('refunds')).resolves.toStrictEqual([]);
  });
});

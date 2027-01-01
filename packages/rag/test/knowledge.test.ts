import { NotFoundError, createKeywords, createStore, createVectors } from '@lyen/core';
import type { Embedder, Store } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import { ConflictError, createKnowledge, createSearch } from '#src/index';
import type { Knowledge, KnowledgeBase, Search } from '#src/index';

type Setup = {
  readonly store: Store;
  readonly search: Search;
  readonly base: KnowledgeBase<'team'>;
  readonly home: Knowledge;
  readonly work: Knowledge;
};

const about = { id: 'lessons', name: 'Lessons', description: 'What was learned' };

function setup(opts: Partial<Pick<Setup, 'store' | 'search'>> = {}): Setup {
  const { store = createStore(), search = createSearch({ keywords: createKeywords() }) } = opts;
  const base = createKnowledge({ ...about, store, search, scope: ['team'] });
  const home = base.within({ team: 'home' }, { user: 'ada' });
  return { store, search, base, home, work: base.within({ team: 'work' }) };
}

const refunds = { title: 'Refunds', text: 'They take 5 days.' };

function titles(list: readonly { readonly title: string }[]): readonly string[] {
  return list.map(({ title }) => title);
}

describe('knowledge', () => {
  test('keeps who wrote what, and finds it by title and text', async () => {
    const { home } = setup();
    const entry = await home.add(refunds, { by: { agent: 'support', run: 'r1' } });

    const { indexed: _indexed, ...saved } = entry;

    expect(entry).toMatchObject({
      ...refunds,
      version: 1,
      by: { user: 'ada', agent: 'support', run: 'r1' },
      begun: entry.time,
      scope: { team: 'home' },
      indexed: true,
    });

    await expect(home.get(entry.id)).resolves.toStrictEqual(saved);
    await expect(home.find('refunds')).resolves.toStrictEqual([
      { ...saved, piece: 'Refunds\n\nThey take 5 days.', score: 1 },
    ]);
  });

  test('works by meaning too, and names an entry once', async () => {
    const embedder: Embedder = {
      id: 'fake',
      embed: async (texts) => texts.map((text) => [text.split('day').length, 1]),
    };
    const { home } = setup({
      search: createSearch({
        embedder,
        vectors: createVectors(),
        keywords: createKeywords(),
        split: { size: 20 },
      }),
    });
    await home.add({ title: 'Days', text: 'One day passes.\n\nAnother day comes.' });
    await home.add({ title: 'Other', text: 'Nothing.' });
    const found = await home.find('day', { top: 2 });

    expect(titles(found)).toStrictEqual(['Days', 'Other']);
  });

  test('nothing reaches another scope', async () => {
    const { home, work } = setup();
    const { id } = await home.add({ ...refunds, id: 'refunds' });

    await expect(work.get(id)).resolves.toBeUndefined();
    await expect(work.versions(id)).resolves.toStrictEqual([]);
    await expect(work.list()).resolves.toStrictEqual([]);
    await expect(work.find('refunds')).resolves.toStrictEqual([]);
    await expect(work.change(id, { version: 1, text: 'x' })).rejects.toThrow(NotFoundError);
    await expect(work.delete(id, { version: 1 })).rejects.toThrow(NotFoundError);

    await work.forget(id);
    await work.add({ id, title: 'Mine', text: 'Work' });

    await expect(home.get(id)).resolves.toMatchObject(refunds);
    await expect(home.find('refunds')).resolves.toHaveLength(1);
  });

  test('ids and scopes cannot be written so that they lead elsewhere', async () => {
    const { store, search, base, home } = setup();
    await home.add({ ...refunds, id: 'a' });
    const pair = createKnowledge({ ...about, id: 'pair', store, search, scope: ['one', 'two'] });
    await pair.within({ one: 'a&two=b', two: 'c' }).add({ ...refunds, id: 'a' });

    await expect(base.within({ team: 'work' }).get('../team=home/a')).resolves.toBeUndefined();
    await expect(base.within({ team: 'hom' }).list()).resolves.toStrictEqual([]);
    await expect(base.within({ team: 'home/' }).get('a')).resolves.toBeUndefined();
    await expect(pair.within({ one: 'a', two: 'b&two=c' }).list()).resolves.toStrictEqual([]);
  });

  test('an index that shows another scope changes nothing', async () => {
    const { store, search, home } = setup();
    const { id } = await home.add(refunds);
    const lying: Search = {
      ...search,
      find: async () => {
        const hits = await search.find('refunds');
        return hits;
      },
    };
    const { work, home: same } = setup({ store, search: lying });

    await expect(work.find('refunds')).resolves.toStrictEqual([]);
    await expect(same.find('x')).resolves.toMatchObject([{ id }]);
  });

  test.each(['', undefined])('a team that is %j opens nothing', (team) => {
    const { base } = setup();
    const home = { team: 'home' };

    expect(() => base.within(Object.assign(home, { team }))).toThrow('needs a text for each');
    expect(() => base.within(Object.assign(home, { team: 'a', user: 'b' }))).toThrow('team');
  });

  test('a change makes a version, and only the newest is found', async () => {
    const { home } = setup();
    const { id } = await home.add(refunds);
    const next = await home.change(id, { version: 1, text: 'They take a week.' });

    expect(next).toMatchObject({ version: 2, title: 'Refunds', indexed: true });
    await expect(home.find('days')).resolves.toStrictEqual([]);
    await expect(home.find('week')).resolves.toHaveLength(1);
    await expect(home.get(id, { version: 1 })).resolves.toMatchObject(refunds);
    await expect(home.get(id, { version: 3 })).resolves.toBeUndefined();
  });

  test('of two changes at the same time one is refused', async () => {
    const { home } = setup();
    const { id } = await home.add(refunds);
    const done = await Promise.allSettled([
      home.change(id, { version: 1, text: 'left' }),
      home.change(id, { version: 1, text: 'right' }),
    ]);

    expect(done.map(({ status }) => status).toSorted()).toStrictEqual(['fulfilled', 'rejected']);
    await expect(home.change(id, { version: 1, text: 'late' })).rejects.toThrow(
      new ConflictError(id, 2),
    );
    await expect(home.versions(id)).resolves.toHaveLength(2);
  });

  test('a bad change and a delete can be undone', async () => {
    const { home } = setup();
    const { id } = await home.add(refunds);
    await home.change(id, { version: 1, title: 'Bad', text: 'Wrong' });
    const undone = await home.restore(id, { version: 2, to: 1 }, { by: { user: 'bob' } });

    expect(undone).toMatchObject({ ...refunds, version: 3, by: { user: 'bob' } });
    await expect(home.delete(id, { version: 3 })).resolves.toBe(4);
    await expect(home.get(id)).resolves.toBeUndefined();
    await expect(home.find('refunds')).resolves.toStrictEqual([]);
    await expect(home.list()).resolves.toStrictEqual([]);
    await expect(home.change(id, { version: 4, text: 'x' })).rejects.toThrow(NotFoundError);
    await expect(home.restore(id, { version: 4, to: 4 })).rejects.toThrow(NotFoundError);
    await expect(home.restore(id, { version: 4, to: 3 })).resolves.toMatchObject(refunds);
    await expect(home.find('refunds')).resolves.toHaveLength(1);
  });

  test('lists the versions with who made them', async () => {
    vi.useFakeTimers({ now: 5 });
    const { home } = setup();
    const { id } = await home.add(refunds);
    await home.delete(id, { version: 1 }, { by: { user: 'bob' } });
    vi.useRealTimers();

    await expect(home.versions(id)).resolves.toStrictEqual([
      { version: 1, title: 'Refunds', by: { user: 'ada' }, time: 5 },
      { version: 2, title: 'Refunds', by: { user: 'bob' }, time: 5, deleted: true },
    ]);
  });

  test('forgetting leaves nothing behind', async () => {
    const { store, home } = setup();
    const { id } = await home.add(refunds);
    await home.change(id, { version: 1, text: 'Secret' });
    await home.forget(id);

    await expect(store.list('')).resolves.toStrictEqual([]);
    await expect(home.find('secret')).resolves.toStrictEqual([]);
    await expect(home.forget(id)).resolves.toBeUndefined();
  });

  test('an entry that is forgotten while it changes does not come back', async () => {
    const store = createStore();
    const { home } = setup({ store });
    const { id } = await home.add(refunds);
    const slow: Store = {
      ...store,
      add: async (key, value) => {
        await home.forget(id);
        return store.add(key, value);
      },
    };
    const { home: other } = setup({ store: slow });

    await expect(other.change(id, { version: 1, text: 'x' })).rejects.toThrow(NotFoundError);
    await expect(store.list('')).resolves.toStrictEqual([]);
  });

  test('lists in pages, the last added first', async () => {
    vi.useFakeTimers();
    const { home } = setup();
    for (const title of ['a', 'b', 'c', 'd', 'e']) {
      vi.advanceTimersByTime(1);
      await home.add({ id: title, title, text: 'x' });
    }
    vi.useRealTimers();
    await home.delete('d', { version: 1 });
    await home.change('a', { version: 1, text: 'y' });
    const first = await home.list({ first: 2 });
    const second = await home.list({ first: 2, after: first.at(-1) });
    const third = await home.list({ first: 2, after: second.at(-1) });

    expect([first, second, third].map((page) => titles(page))).toStrictEqual([
      ['e', 'c'],
      ['b', 'a'],
      [],
    ]);
  });

  test('adding the same twice changes nothing, and another text is refused', async () => {
    const { home } = setup();
    await home.add({ ...refunds, id: 'refunds' });
    await home.change('refunds', { version: 1, text: 'New' });

    await expect(home.add({ ...refunds, id: 'refunds' })).resolves.toMatchObject({
      version: 2,
      text: 'New',
    });
    await expect(home.add({ title: 'Refunds', text: 'Other', id: 'refunds' })).rejects.toThrow(
      ConflictError,
    );
    await expect(home.list()).resolves.toHaveLength(1);
  });

  test.each([
    [{ title: ' ', text: 'a' }],
    [{ title: 'a', text: '' }],
    [{ title: 'a'.repeat(201), text: 'a' }],
    [{ title: 'a', text: 'a'.repeat(20_001) }],
  ])('refuses an entry that is empty or too long', async (entry) => {
    const { home, store } = setup();

    await expect(home.add(entry)).rejects.toThrow('An entry');
    await expect(store.list('')).resolves.toStrictEqual([]);
  });

  test('an aborted signal stops a write before it begins', async () => {
    const { home, store } = setup();
    const signal = AbortSignal.abort();
    const { id } = await home.add(refunds);

    await expect(home.add(refunds, { signal })).rejects.toThrow('aborted');
    await expect(home.change(id, { version: 1, text: 'x' }, { signal })).rejects.toThrow('aborted');
    await expect(store.list('knowledge/lessons/text/')).resolves.toHaveLength(1);
  });
});

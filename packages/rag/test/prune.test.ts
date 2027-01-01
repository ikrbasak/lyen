import { createKeywords, createStore } from '@lyen/core';
import type { Store } from '@lyen/core';
import { describe, expect, test } from 'vitest';
import { ConflictError, createKnowledge, createSearch } from '#src/index';
import type { Knowledge, KnowledgeBase } from '#src/index';

const hour = 3_600_000;
const first = { id: 'refunds', title: 'Refunds', text: 'They take 5 days.' };

type Setup = {
  readonly store: Store;
  readonly base: KnowledgeBase<'team'>;
  readonly home: Knowledge;
};

function setup(): Setup {
  const store = createStore();
  const base = createKnowledge({
    id: 'lessons',
    name: 'Lessons',
    description: 'What was learned',
    store,
    search: createSearch({ keywords: createKeywords() }),
    scope: ['team'],
  });
  return { store, base, home: base.within({ team: 'home' }) };
}

// Makes everything look as if it was written an hour ago.
async function age(store: Store): Promise<void> {
  for (const { key, value } of await store.list('knowledge/lessons/text/')) {
    await store.set(key, Object.assign(value ?? {}, { time: Date.now() - hour }));
  }
}

async function numbers(home: Knowledge, id: string): Promise<readonly number[]> {
  const list = await home.versions(id);
  return list.map(({ version }) => version);
}

describe('removing old knowledge', () => {
  test('versions go once they were replaced long ago, and the newest stays', async () => {
    const { store, base, home } = setup();
    await home.add(first);
    await home.change(first.id, { version: 1, text: 'They take 4 days.' });
    await home.change(first.id, { version: 2, text: 'They take 3 days.' });
    await age(store);
    await home.change(first.id, { version: 3, text: 'They take 2 days.' });

    await expect(base.prune({ age: hour * 2 })).resolves.toBe(0);
    await expect(base.prune({ age: hour / 2, batch: 1 })).resolves.toBe(2);
    // Version 3 was in use until a moment ago, so it can still be restored.
    await expect(numbers(home, first.id)).resolves.toStrictEqual([3, 4]);
    await expect(home.restore(first.id, { version: 4, to: 3 })).resolves.toMatchObject({
      version: 5,
      text: 'They take 3 days.',
    });
    expect(JSON.stringify(await store.list(''))).not.toContain('5 days');
  });

  test('adding the same again still changes nothing, and something else conflicts', async () => {
    const { store, base, home } = setup();
    await home.add(first);
    await home.change(first.id, { version: 1, text: 'They take 4 days.' });
    await base.prune({ age: 0 });

    await expect(home.add(first)).resolves.toMatchObject({ version: 2 });
    await expect(home.add({ ...first, text: 'No.' })).rejects.toThrow(ConflictError);
    await expect(store.list('knowledge/lessons/list/')).resolves.toHaveLength(1);
  });

  test('a deleted entry goes for good, in every scope', async () => {
    const { store, base, home } = setup();
    await home.add(first);
    await home.delete(first.id, { version: 1 });
    const work = base.within({ team: 'work' });
    await work.add(first);
    await work.delete(first.id, { version: 1 });

    await expect(base.prune({ age: hour })).resolves.toBe(0);
    await expect(base.prune({ age: 0 })).resolves.toBe(4);
    await expect(store.list('')).resolves.toStrictEqual([]);
    await expect(home.add({ ...first, text: 'New.' })).resolves.toMatchObject({ version: 1 });
  });

  test('a wrong age or an abort removes nothing', async () => {
    const { base, home } = setup();
    await home.add(first);
    await home.delete(first.id, { version: 1 });

    await expect(base.prune({ age: -1 })).rejects.toThrow('from 0 on');
    await expect(base.prune({ age: 0, signal: AbortSignal.abort() })).rejects.toThrow('aborted');
    await expect(numbers(home, first.id)).resolves.toStrictEqual([1, 2]);
  });
});

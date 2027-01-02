import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { archive, cache, keywords, pruning, store, talking, vectors } from '@lyen/contract';
import { createKit } from '@lyen/core';
import { pino } from 'pino';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { sqlite } from '#src/index';

const log = pino({ enabled: false });
const { tool, start } = createKit();

describe('the services in SQLite', () => {
  test.each(store)('store: $name', async ({ run, expected }) => {
    await expect(run(sqlite(':memory:').store)).resolves.toStrictEqual(expected);
  });

  test.each(archive)('archive: $name', async ({ run, expected }) => {
    await expect(run(sqlite(':memory:').archive)).resolves.toStrictEqual(expected);
  });

  test.each(cache)('cache: $name', async ({ run, expected }) => {
    await expect(run(sqlite(':memory:').cache)).resolves.toStrictEqual(expected);
  });

  test.each(keywords)('keywords: $name', async ({ run, expected }) => {
    await expect(run(sqlite(':memory:').keywords)).resolves.toStrictEqual(expected);
  });

  test.each(pruning)('prune: $name', async ({ run, expected }) => {
    await expect(run(sqlite(':memory:'))).resolves.toStrictEqual(expected);
  });

  test.each(talking)('talk: $name', async ({ run, expected }) => {
    const db = sqlite(':memory:');

    await expect(run([db, db])).resolves.toStrictEqual(expected);
  });

  test.each(vectors)('vectors: $name', async ({ run, expected }) => {
    await expect(run(sqlite(':memory:').vectors)).resolves.toStrictEqual(expected);
  });

  test('vectors of another length are an error', async () => {
    const db = sqlite(':memory:');
    await db.vectors.set([{ id: 'a', vector: [1, 0], data: {} }]);

    await expect(db.vectors.find({ vector: [1], top: 1 })).rejects.toThrow('cannot be compared');
  });

  test('the other services work after keywords were removed', async () => {
    const db = sqlite(':memory:');
    await db.keywords.set([{ id: 'a', text: 'old', data: { open: true } }]);
    await db.keywords.delete({ open: true });
    await db.store.set('a', 1);
    await db.store.delete('a');
    await db.vectors.delete({});

    expect([await db.store.add('a', 2), await db.store.get('a')]).toStrictEqual([true, 2]);
  });

  test('keywords that cannot be saved leave the old ones in place', async () => {
    const db = sqlite(':memory:');
    await db.keywords.set([{ id: 'a', text: 'old', data: {} }]);
    const items = [
      { id: 'a', text: 'new', data: {} },
      { id: 'b', text: 'new', data: { size: 1n } },
    ];

    // @ts-expect-error JSON has no such number
    await expect(db.keywords.set(items)).rejects.toThrow('BigInt');
    await expect(db.keywords.find({ text: 'old new', top: 5 })).resolves.toHaveLength(1);
    await expect(db.keywords.find({ text: 'new', top: 5 })).resolves.toStrictEqual([]);
  });

  test('workers with separate connections share a file, and data outlives them', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'lyen-sqlite-'));
    const file = path.join(dir, 'app.db');
    const seen: string[] = [];
    const work = tool({
      id: 'work',
      name: 'Work',
      description: 'Works',
      input: z.string(),
      needs: [],
      run: async ({ input, sleep }) => {
        await sleep(5);
        seen.push(input);
      },
    });
    const dbs = [sqlite(file), sqlite(file), sqlite(file)];
    const [first, ...others] = dbs.map((db) => start({ tools: { work }, store: db.store, log }));
    const inputs = ['a', 'b', 'c', 'd', 'e', 'f'];
    await Promise.all(inputs.map(async (input) => first?.queue('work', input)));
    const workers = others.map((app) => app.work({ poll: 5 }));
    await vi.waitFor(async () => {
      await expect(first?.runs()).resolves.toStrictEqual([]);
    });
    await Promise.all(workers.map(async (worker) => worker.stop()));
    await dbs[0]?.store.set('kept', 1);
    for (const db of dbs) {
      db.close();
    }
    const again = sqlite(file);
    const kept = await again.store.get('kept');
    again.close();
    await rm(dir, { recursive: true });

    expect(seen.toSorted()).toStrictEqual(inputs);
    expect(kept).toBe(1);
  });
});

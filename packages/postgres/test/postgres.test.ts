import { setTimeout } from 'node:timers/promises';
import {
  archive,
  cache,
  keywords as cases,
  events,
  pruning,
  store,
  talking,
  vectors,
} from '@lyen/contract';
import { createKit } from '@lyen/core';
import { pino } from 'pino';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { keywords, pgvector } from '#src/index';
import { ignore, open } from '#test/pools';

const log = pino({ enabled: false });
const { tool, topic, start } = createKit();

describe('the services in a Postgres server', () => {
  test.each(store)('store: $name', async ({ run, expected }) => {
    await using own = await open();

    await expect(run(own.db.store)).resolves.toStrictEqual(expected);
  });

  test.each(archive)('archive: $name', async ({ run, expected }) => {
    await using own = await open();

    await expect(run(own.db.archive)).resolves.toStrictEqual(expected);
  });

  test.each(cache)('cache: $name', async ({ run, expected }) => {
    await using own = await open();

    await expect(run(own.db.cache)).resolves.toStrictEqual(expected);
  });

  test.each(events)('events: $name', async ({ run, expected }) => {
    await using own = await open();

    await expect(run(own.db.events)).resolves.toStrictEqual(expected);
  });

  test.each(pruning)('prune: $name', async ({ run, expected }) => {
    await using own = await open();
    const vecs = await pgvector(own.pool, { size: 2 });

    await expect(run({ ...own.db, vectors: vecs })).resolves.toStrictEqual(expected);
  });

  test.each(talking)('talk: $name', async ({ run, expected }) => {
    await using own = await open();
    const other = await own.again();

    await expect(run([own.db, other])).resolves.toStrictEqual(expected);
  });

  test.each(vectors)('vectors: $name', async ({ run, expected }) => {
    await using own = await open();
    const vecs = await pgvector(own.pool, { size: 2 });

    await expect(run(vecs)).resolves.toStrictEqual(expected);
  });

  test.each(cases)('keywords: $name', async ({ run, expected }) => {
    await using own = await open();

    await expect(run(await keywords(own.pool))).resolves.toStrictEqual(expected);
  });

  test('keywords have an index, any table name, and a check', async () => {
    await using own = await open();
    const names = await keywords(own.pool, { table: 'own "table"' });
    await names.set([{ id: 'a', text: 'red', data: {} }]);
    const { rows } = await own.pool.query(
      `EXPLAIN SELECT id FROM "own ""table""" WHERE words @@ $$red$$::tsquery`,
    );
    const found = await names.find({ text: 'red', top: 1 });
    await names.check?.();
    await own.pool.query('DROP TABLE "own ""table"""');

    expect(JSON.stringify(rows)).toContain('_words');
    expect(found).toHaveLength(1);
    await expect(names.check?.()).rejects.toThrow('does not exist');
  });

  test('two writes of the same keywords do not block each other', async () => {
    await using own = await open();
    const names = await keywords(own.pool);
    const items = [...Array.from({ length: 200 }).keys()].map((at) => ({
      id: String(at),
      text: `red w${at}`,
      data: {},
    }));
    await Promise.all([items, items.toReversed(), items].map(async (list) => names.set(list)));

    await expect(names.find({ text: 'red', top: 500 })).resolves.toHaveLength(200);
  });

  test('many processes can create the tables at once', async () => {
    await using own = await open();
    await own.pool.query('DROP TABLE lyen_store, lyen_cache, lyen_runs, lyen_steps');
    const all = Array.from({ length: 8 }, async () => {
      await own.again();
      await pgvector(own.pool, { size: 2 });
      await keywords(own.pool);
    });

    await expect(Promise.all(all)).resolves.toHaveLength(8);
  });

  test('a write to the cache removes what is too old', async () => {
    await using own = await open();
    await own.db.cache.set('old', 1, 0);
    await own.db.cache.set('new', 2, 60_000);
    const { rows } = await own.pool.query('SELECT key FROM lyen_cache');

    expect(rows).toStrictEqual([{ key: 'new' }]);
  });

  test('vectors of another length are an error, and the pool still works', async () => {
    await using own = await open();
    const vecs = await pgvector(own.pool, { size: 2 });

    await expect(vecs.set([{ id: 'a', vector: [1], data: {} }])).rejects.toThrow('dimensions');
    await expect(vecs.find({ vector: [1], top: 1 })).rejects.toThrow('dimensions');
    await expect(vecs.find({ vector: [1, 0], top: 1 })).resolves.toStrictEqual([]);
  });

  test.each([2, 2001, 4001])('vectors of length %i find as many as asked for', async (size) => {
    await using own = await open();
    const vecs = await pgvector(own.pool, { size, table: 'own "table"' });
    const rest = Array.from({ length: size - 1 }, () => 1);
    const items = [...Array.from({ length: 200 }).keys()].map((at) => ({
      id: String(at),
      vector: [at, ...rest],
      data: {},
    }));
    await vecs.set(items);
    await vecs.set(items);
    await own.pool.query('ANALYZE');
    const found = await vecs.find({ vector: [199, ...rest], top: 100 });

    expect(found).toHaveLength(100);
    expect(found[0]?.score).toBeCloseTo(1, 3);
  });

  test('events reach other processes, also after a lost connection', async () => {
    await using own = await open();
    const other = await own.again();
    const seen: unknown[] = [];
    await own.db.events.subscribe('a', (data) => {
      seen.push(data);
    });
    await other.events.publish('a', 1);
    await vi.waitFor(() => {
      expect(seen).toStrictEqual([1]);
    });
    await own.pool.query(`
      SELECT pg_terminate_backend(pid) FROM pg_stat_activity
      WHERE query LIKE 'LISTEN%' AND datname = current_database()
    `);
    await vi.waitFor(
      async () => {
        await other.events.publish('a', 2);

        expect(seen).toContain(2);
      },
      { timeout: 5000, interval: 100 },
    );

    expect(seen[0]).toBe(1);
  });

  test('an app is healthy until its database is gone', async () => {
    await using own = await open();
    const { store: kept, cache: cached, events: sent } = await own.again();
    const vecs = await pgvector(own.pool, { size: 2 });
    const app = start({
      store: kept,
      cache: cached,
      events: sent,
      checks: { vectors: async () => vecs.check?.() },
      log,
    });
    const before = await app.health();
    await own.pool.query('DROP TABLE lyen_vectors, lyen_cache');
    const after = await app.health();

    expect(before.checks.map(({ id, ok }) => [id, ok])).toStrictEqual([
      ['store', true],
      ['cache', true],
      ['events', true],
      ['vectors', true],
    ]);
    expect(after.checks.filter(({ ok }) => !ok).map(({ id }) => id)).toStrictEqual([
      'cache',
      'vectors',
    ]);
  });

  test('closed events cannot be subscribed to', async () => {
    await using own = await open();
    await own.db.close();

    await expect(own.db.events.subscribe('a', ignore)).rejects.toThrow('closed');
  });

  test('workers in several processes share the work, and an event wakes a run', async () => {
    await using own = await open();
    const paid = topic({
      id: 'paid',
      name: 'Paid',
      description: 'An order was paid',
      data: z.object({ order: z.string() }),
    });
    const seen: string[] = [];
    const work = tool({
      id: 'work',
      name: 'Work',
      description: 'Works',
      input: z.string(),
      needs: [],
      run: async ({ input, wait }) => {
        await wait(paid, { match: { order: input } });
        seen.push(input);
        return input;
      },
    });
    const dbs = await Promise.all([1, 2, 3].map(async () => own.again()));
    const [first, ...others] = dbs.map(({ store: kept, events: sent }) =>
      start({ tools: { work }, store: kept, events: sent, log }),
    );
    const inputs = ['a', 'b', 'c', 'd', 'e', 'f'];
    await Promise.all(inputs.map(async (input) => first?.queue('work', input, { id: input })));
    const followed = first?.follow('work', 'a').result;
    const results = Promise.all(inputs.map(async (id) => first?.result('work', id)));
    const workers = others.map((app) => app.work({ poll: 20 }));
    await vi.waitFor(async () => {
      await expect(own.db.store.list('wait/')).resolves.toHaveLength(inputs.length);
    });
    await Promise.all(inputs.map(async (order) => first?.send(paid, { order })));
    await vi.waitFor(
      async () => {
        await expect(first?.runs()).resolves.toStrictEqual([]);
      },
      { timeout: 5000 },
    );
    await Promise.all(workers.map(async (worker) => worker.stop()));

    expect(seen.toSorted()).toStrictEqual(inputs);
    await expect(followed).resolves.toBe('a');
    await expect(results).resolves.toStrictEqual(inputs);
  });

  test('limits hold for workers with separate connections', async () => {
    await using own = await open();
    const now = { active: 0, most: 0 };
    const times: number[] = [];
    const work = tool({
      id: 'work',
      name: 'Work',
      description: 'Works',
      input: z.string(),
      needs: [],
      run: async ({ input }) => {
        times.push(Date.now());
        now.active += 1;
        now.most = Math.max(now.most, now.active);
        await setTimeout(20);
        now.active -= 1;
        return input;
      },
    });
    const dbs = await Promise.all([1, 2, 3].map(async () => own.again()));
    const apps = dbs.map(({ store: kept, events: sent }) =>
      start({ tools: { work }, store: kept, events: sent, log }),
    );
    const limits = { work: { total: 2, rate: { max: 4, per: 300 } } };
    const workers = apps.map((app) => app.work({ poll: 20, limits }));
    const inputs = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
    await Promise.all(inputs.map(async (input) => apps[0]?.queue('work', input, { id: input })));
    await Promise.all(inputs.map(async (id) => apps[0]?.result('work', id)));
    await Promise.all(workers.map(async (worker) => worker.stop()));
    const gaps = times.slice(4).map((time, at) => time - Number(times[at]));

    expect(times).toHaveLength(inputs.length);
    expect(now.most).toBe(2);
    // A start is counted a moment before the tool runs.
    expect(Math.min(...gaps)).toBeGreaterThan(250);
  });
});

import { setTimeout } from 'node:timers/promises';
import { cache, events, pruning, store, talking } from '@lyen/contract';
import { createKit, createVectors } from '@lyen/core';
import { pino } from 'pino';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { ignore, open } from '#test/clients';

const log = pino({ enabled: false });
const { tool, topic, start } = createKit();

describe('the services in a Redis server', () => {
  test.each(store)('store: $name', async ({ run, expected }) => {
    await using own = await open();

    await expect(run(own.db.store)).resolves.toStrictEqual(expected);
  });

  test.each(cache)('cache: $name', async ({ run, expected }) => {
    await using own = await open();

    await expect(run(own.db.cache)).resolves.toStrictEqual(expected);
  });

  test.each(pruning)('prune: $name', async ({ run, expected }) => {
    await using own = await open();

    await expect(run({ ...own.db, vectors: createVectors() })).resolves.toStrictEqual(expected);
  });

  test.each(events)('events: $name', async ({ run, expected }) => {
    await using own = await open();

    await expect(run(own.db.events)).resolves.toStrictEqual(expected);
  });

  test.each(talking)('talk: $name', async ({ run, expected }) => {
    await using own = await open();
    const other = await own.again();

    await expect(run([own.db, other])).resolves.toStrictEqual(expected);
  });

  test('a list can be long', async () => {
    await using own = await open();
    const keys = Array.from({ length: 2500 }).keys();
    await Promise.all([...keys].map(async (key) => own.db.store.set(`a/${key}`, key)));
    const list = await own.db.store.list('a/');

    expect(list).toHaveLength(2500);
    expect(list.filter(({ key, value }) => key !== `a/${String(value)}`)).toStrictEqual([]);
  });

  test('a cache takes any time', async () => {
    await using own = await open();
    await own.db.cache.set('none', 1, 0);
    await own.db.cache.set('part', 1, 60_000.5);
    await vi.waitFor(async () => {
      await expect(own.db.cache.get('none')).resolves.toBeUndefined();
    });

    await expect(own.db.cache.get('part')).resolves.toBe(1);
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
    await own.send('CLIENT', 'KILL', 'TYPE', 'pubsub');
    await vi.waitFor(
      async () => {
        await other.events.publish('a', 2);

        expect(seen).toContain(2);
      },
      { timeout: 5000, interval: 100 },
    );

    expect(seen[0]).toBe(1);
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

  test('limits hold for workers with their own connections', async () => {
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

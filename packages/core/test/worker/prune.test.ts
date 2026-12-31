import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createCache, createKit, createMemory, createStore, prune } from '#src/index';
import type { Cache, Pruned, Store } from '#src/index';
import { log } from '#test/log';

type Deps = { store: Store };

const { tool, topic, start } = createKit<Deps>();
const about = { name: 'Test', description: 'Tests' };
const said = topic({ ...about, id: 'said', data: z.string() });

const fail = tool({
  ...about,
  id: 'fail',
  input: z.string(),
  needs: [],
  run: async ({ input, step }): Promise<string> => {
    await step(async () => input);
    throw new Error('Failed');
  },
});
const listen = tool({
  ...about,
  id: 'listen',
  input: z.string(),
  needs: [],
  run: async ({ wait }) => wait(said),
});
const clean = tool({
  ...about,
  id: 'clean',
  input: z.object({}),
  needs: ['store'],
  run: async ({ deps, signal }): Promise<Pruned> =>
    prune({ store: deps.store, runs: { age: 0 }, signal }),
});

async function keys(store: Store): Promise<readonly string[]> {
  const list = await store.list('');
  return list.map(({ key }) => key);
}

describe('removing old data', () => {
  test('a tool can do it in a worker, as a schedule would', async () => {
    const store = createStore();
    const app = start({ tools: { fail, clean }, deps: { store }, store, log });
    await Promise.allSettled([app.run('fail', 'a', { id: 'a' })]);
    const done = vi.fn<(run: { data: unknown }) => void>();
    await app.queue('clean', {});
    const worker = app.work({ poll: 5, done });
    await vi.waitFor(() => {
      expect(done).toHaveBeenCalledTimes(1);
    });
    await worker.stop();

    expect(done.mock.calls[0]?.[0]).toMatchObject({ data: { runs: 1 } });
    await expect(app.runs()).resolves.toStrictEqual([]);
  });

  test('a wrong age removes nothing at all', async () => {
    const store = createStore();
    const app = start({ tools: { fail }, store, log });
    await Promise.allSettled([app.run('fail', 'a')]);
    const wrong = prune({ store, runs: { age: 0 }, events: { age: Number.NaN } });

    await expect(wrong).rejects.toThrow('from 0 on, not NaN');
    await expect(app.runs()).resolves.toHaveLength(1);
    await expect(createMemory({ store }).prune({ age: -1 })).rejects.toThrow('from 0 on');
  });

  test('an abort stops it between two runs', async () => {
    const store = createStore();
    const app = start({ tools: { fail }, store, log });
    await Promise.allSettled(['a', 'b', 'c'].map(async (id) => app.run('fail', id, { id })));
    const stop = new AbortController();
    const slow: Store = {
      ...store,
      clear: async (prefix) => {
        stop.abort(new Error('Enough'));
        await store.clear(prefix);
      },
    };
    const work = prune({ store: slow, runs: { age: 0 }, batch: 0, signal: stop.signal });

    await expect(work).rejects.toThrow('Enough');
    await expect(app.runs()).resolves.toHaveLength(2);
  });

  test('a run that goes on in the meantime stays', async () => {
    const store = createStore();
    const app = start({ tools: { fail }, store, log });
    await Promise.allSettled([app.run('fail', 'a', { id: 'a' })]);
    const row = z.looseObject({}).parse(await store.get('run/a'));
    const late: Store = {
      ...store,
      list: async (prefix, opts) => {
        const list = await store.list(prefix, opts);
        await store.set('run/a', { ...row, status: 'running' });
        return list;
      },
    };

    await expect(prune({ store: late, runs: { age: 0 } })).resolves.toMatchObject({ runs: 0 });
    await expect(app.runs()).resolves.toMatchObject([{ status: 'running' }]);
  });

  test('what a dropped run waited for goes with old events', async () => {
    const store = createStore();
    const app = start({ tools: { listen }, store, log });
    const worker = app.work({ poll: 5 });
    const ids = await Promise.all([app.queue('listen', 'a'), app.queue('listen', 'b')]);
    await vi.waitFor(async () => {
      const runs = await app.runs();

      expect(runs.map(({ status }) => status)).toStrictEqual(['paused', 'paused']);
    });
    await worker.stop();
    await app.drop(ids[0]);
    await prune({ store, events: { age: 60_000 } });
    const young = await keys(store);
    await prune({ store, events: { age: 0 } });
    const left = await keys(store);

    expect(young.filter((key) => key.startsWith('wait/'))).toHaveLength(2);
    expect(left.filter((key) => key.startsWith('wait/'))).toStrictEqual([
      expect.stringContaining(ids[1]),
    ]);
  });

  test('a cache without the method cleans itself', async () => {
    const store = createStore();
    const cache = createCache();
    await cache.set('a', 1, 1);
    await setTimeout(5);
    const own: Cache = {
      get: async (key) => cache.get(key),
      set: async (key, value, ttl) => cache.set(key, value, ttl),
      delete: async (key) => cache.delete(key),
    };

    await expect(prune({ store, cache: own })).resolves.toMatchObject({ cache: 0 });
    await expect(prune({ store, cache })).resolves.toMatchObject({ cache: 1 });
  });
});

import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { NotFoundError, createEvents, createKit, createStore } from '#src/index';
import type { App, Events, Store } from '#src/index';
import { crashed } from '#test/crash';
import { log } from '#test/log';

type Hook = (signal: AbortSignal) => Promise<string>;

const { tool, start } = createKit<{ hook: Hook }>();
const quick = { poll: 5, lease: 60 };
const work = tool({
  id: 'work',
  name: 'Work',
  description: 'Works',
  input: z.string(),
  needs: ['hook'],
  run: async ({ deps, signal, step }) => {
    await step(async () => 'begun');
    return deps.hook(signal);
  },
});
const tools = { work };
const failing = { status: z.literal('failed') };

async function fine(): Promise<string> {
  return 'fine';
}

// Rejects when the signal aborts.
async function endless(signal: AbortSignal): Promise<string> {
  const { promise, reject } = Promise.withResolvers<string>();
  signal.addEventListener('abort', () => {
    reject(signal.reason);
  });
  return promise;
}

function boot(hook: Hook, store: Store, events?: Events): App<typeof tools> {
  return start({ tools, deps: { hook }, store, log, ...(events && { events }) });
}

type Begun = {
  readonly id: string;
  readonly store: Store;
  readonly app: App<typeof tools>;
  readonly hook: ReturnType<typeof vi.fn<Hook>>;
  readonly close: () => Promise<void>;
};

// A run that a worker works on.
async function begin(opts = quick): Promise<Begun> {
  const store = createStore();
  const hook = vi.fn<Hook>(endless);
  const app = boot(hook, store);
  const worker = app.work(opts);
  const id = await app.queue('work', 'a');
  await vi.waitFor(() => {
    expect(hook).toHaveBeenCalledTimes(1);
  });
  return { id, store, app, hook, close: async () => worker.stop({ wait: 0 }) };
}

describe('stopping a run of another process', () => {
  test('a run whose process is gone never starts again, and can go on later', async () => {
    const { id, store, close } = await begin();
    const left = await crashed(store);
    await close();
    const hook = vi.fn<Hook>(fine);
    const app = boot(hook, left);
    await app.stop(id);
    const worker = app.work(quick);
    await app.result('work', await app.queue('work', 'b'));

    expect(hook).toHaveBeenCalledTimes(1);
    await expect(app.peek('work', id)).resolves.toMatchObject({ status: 'stopped' });
    await expect(app.stop(id)).rejects.toThrow(NotFoundError);
    await expect(app.continue('work', id)).resolves.toBe('fine');

    await worker.stop();
  });

  test('waits for the lease of a process that is gone, and keeps workers from the run', async () => {
    const { id, store, close } = await begin();
    const left = await crashed(store);
    await close();
    const until = Date.now() + 100;
    await left.set(`lease/${id}/000000009`, { token: 'gone', until });
    const hook = vi.fn<Hook>(fine);
    const app = boot(hook, left);
    const worker = app.work(quick);
    await app.stop(id);
    const waited = Date.now();
    await worker.stop();

    expect(waited).toBeGreaterThanOrEqual(until);
    expect(hook).not.toHaveBeenCalled();
    await expect(app.peek('work', id)).resolves.toMatchObject({ status: 'stopped' });
  });

  test('a worker that takes the run over at the same moment stops it', async () => {
    const { id, store, close } = await begin();
    const all = await Promise.all(Array.from({ length: 20 }, async () => crashed(store)));
    await close();
    const ended = await Promise.all(
      all.map(async (left) => {
        const app = boot(endless, left);
        const worker = boot(endless, left).work(quick);
        await app.stop(id);
        const { status } = await app.peek('work', id);
        await worker.stop();
        return status;
      }),
    );

    expect(new Set(ended)).toStrictEqual(new Set(['stopped']));
  });

  test('a run that failed right before its process was gone gets no other try', async () => {
    const store = createStore();
    const left: Store[] = [];
    const failed = { status: 'failed' };
    const watched: Store = {
      ...store,
      set: async (key, value) => {
        await store.set(key, value);
        const rows = [value].filter((row) => z.object(failing).safeParse(row).success);
        left.push(...(await Promise.all(rows.map(async () => crashed(store)))));
      },
    };
    const hook = vi.fn<Hook>(async () => {
      throw new Error('offline');
    });
    const worker = boot(hook, watched).work(quick);
    const id = await boot(hook, watched).queue('work', 'a', { retry: { max: 1, delay: 1 } });
    await vi.waitFor(() => {
      expect(left.length).toBeGreaterThan(0);
    });
    await worker.stop();
    const [found = store] = left;
    const app = boot(hook, found);

    await expect(found.get(`run/${id}`)).resolves.toMatchObject(failed);

    await app.stop(id);

    await expect(app.peek('work', id)).resolves.toMatchObject({ status: 'stopped' });
    await expect(found.list('due/')).resolves.toStrictEqual([]);
  });

  test('a process that cannot be reached stops its run by itself', async () => {
    const { id, store, hook, close } = await begin();
    const app = boot(fine, store);
    await app.stop(id);
    await close();

    expect(hook.mock.calls).toMatchObject([[{ reason: { name: 'StoppedError' } }]]);
    await expect(app.peek('work', id)).resolves.toMatchObject({ status: 'stopped' });
  });

  test('a run that ends first is not found, and nothing is left', async () => {
    const store = createStore();
    const gate = Promise.withResolvers<string>();
    const hook = vi.fn<Hook>(async () => gate.promise);
    const app = boot(hook, store);
    const worker = app.work({ poll: 5 });
    const id = await app.queue('work', 'a', { keep: 0 });
    await vi.waitFor(() => {
      expect(hook).toHaveBeenCalledTimes(1);
    });
    const stopped = Promise.allSettled([boot(fine, store).stop(id)]);
    await vi.waitFor(async () => {
      await expect(store.list('halt/')).resolves.toHaveLength(1);
    });
    gate.resolve('done');
    const [res] = await stopped;
    await worker.stop();

    expect(res).toMatchObject({ reason: { name: 'NotFoundError' } });
    await expect(store.list('')).resolves.toStrictEqual([]);
  });

  test('a run that someone goes on with is stopped too', async () => {
    const { id, store, app, close } = await begin();
    await app.stop(id);
    await close();
    const events = createEvents();
    const hook = vi.fn<Hook>(endless);
    const again = Promise.allSettled([boot(hook, store, events).continue('work', id)]);
    await vi.waitFor(() => {
      expect(hook).toHaveBeenCalledTimes(1);
    });
    await boot(fine, store, events).stop(id);
    const [res] = await again;

    expect(res).toMatchObject({ reason: { name: 'StoppedError' } });
    await expect(app.peek('work', id)).resolves.toMatchObject({ status: 'stopped' });
  });
});

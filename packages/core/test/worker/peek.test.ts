import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { MovedError, NotFoundError, createKit, createStore, takeLease } from '#src/index';
import type { App, Store } from '#src/index';
import { log } from '#test/log';

const { tool, start } = createKit<{ hook: (signal: AbortSignal) => Promise<string> }>();
const quick = { poll: 5 };
const about = { name: 'Work', description: 'Works', input: z.string() };

const work = tool({
  ...about,
  id: 'work',
  needs: ['hook'],
  run: async ({ deps, signal }) => deps.hook(signal),
});
const sure = tool({
  ...about,
  id: 'sure',
  needs: [],
  run: async ({ sleep, ask, input }) => {
    await sleep(Number(input));
    return ask('Sure?', z.string());
  },
});
const tools = { work, sure };

async function fine(): Promise<string> {
  return 'fine';
}

async function broken(): Promise<string> {
  throw new Error('broken');
}

// Rejects when the signal aborts.
async function endless(signal: AbortSignal): Promise<string> {
  const { promise, reject } = Promise.withResolvers<string>();
  signal.addEventListener('abort', () => {
    reject(signal.reason);
  });
  return promise;
}

function boot(hook: typeof endless, store: Store = createStore()): App<typeof tools> {
  return start({ tools, deps: { hook }, store, log });
}

describe('a look at one run', () => {
  test('says that a run waits for a worker, and then what it returned', async () => {
    const app = boot(fine);
    const id = await app.queue('work', 'a');

    await expect(app.peek('work', id)).resolves.toMatchObject({ id, status: 'queued' });

    const worker = app.work(quick);
    await app.result('work', id);

    await expect(app.peek('work', id)).resolves.toMatchObject({ id, status: 'done', data: 'fine' });

    await worker.stop();
  });

  test('tells a run that waits for a person from one that sleeps', async () => {
    const app = boot(fine);
    const worker = app.work(quick);
    const [asks, sleeps] = [await app.queue('sure', '1'), await app.queue('sure', '60000')];
    await vi.waitFor(async () => {
      await expect(app.peek('sure', asks)).resolves.toMatchObject({
        status: 'paused',
        question: 'Sure?',
      });
      await expect(app.runs()).resolves.toContainEqual(
        expect.objectContaining({ id: sleeps, status: 'paused' }),
      );
    });

    const seen = await app.peek('sure', sleeps);

    expect(seen).toMatchObject({ id: sleeps, status: 'queued' });
    expect(seen).toHaveProperty('until');

    await worker.stop();
  });

  test('does not call a run failed that is tried again', async () => {
    const app = boot(broken);
    const worker = app.work(quick);
    const last = await app.queue('work', 'a', { retry: { max: 0 } });
    const again = await app.queue('work', 'a', { retry: { max: 1, delay: 60_000 } });
    await vi.waitFor(async () => {
      await expect(app.runs()).resolves.toStrictEqual([
        expect.objectContaining({ error: 'broken' }),
        expect.objectContaining({ error: 'broken' }),
      ]);
    });

    await expect(app.peek('work', last)).resolves.toMatchObject({
      status: 'failed',
      error: 'broken',
    });
    await expect(app.peek('work', again)).resolves.toMatchObject({ status: 'queued' });

    await worker.stop();
  });

  test('knows a run that was stopped, and none of another tool', async () => {
    const app = boot(fine);
    const id = await app.queue('work', 'a');
    await app.stop(id);

    await expect(app.peek('work', id)).resolves.toMatchObject({ id, status: 'stopped' });
    await expect(app.peek('sure', id)).rejects.toThrow(NotFoundError);
    await expect(app.peek('work', 'nobody')).rejects.toThrow(NotFoundError);
  });

  test('a run that goes on elsewhere learns that from its signal', async () => {
    const reasons: unknown[] = [];
    const app = boot(async (signal) => {
      try {
        return await endless(signal);
      } finally {
        reasons.push(signal.reason);
      }
    });
    const worker = app.work(quick);
    const id = await app.queue('work', 'a');
    await vi.waitFor(async () => {
      await expect(app.peek('work', id)).resolves.toMatchObject({ status: 'running' });
    });
    await worker.stop({ wait: 0 });

    expect(reasons).toStrictEqual([expect.any(MovedError)]);
    await expect(app.peek('work', id)).resolves.toMatchObject({ status: 'queued' });
  });

  test('a lease that is lost says the same', async () => {
    const store = createStore();
    const { lease } = await takeLease(store, 'a', 60);
    await store.clear('lease/');
    await vi.waitFor(
      () => {
        expect(lease?.lost.reason).toBeInstanceOf(MovedError);
      },
      { timeout: 5000 },
    );

    expect({ held: await lease?.held() }).toStrictEqual({ held: false });
  });
});

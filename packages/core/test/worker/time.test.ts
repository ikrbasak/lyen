import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { z } from 'zod';
import { createKit, createStore, mockModel, prune } from '#src/index';
import type { App, RunInfo, Store } from '#src/index';
import { crashed } from '#test/crash';
import { log } from '#test/log';
import { boot as chat, context } from '#test/talk/talk';

type Hook = (signal: AbortSignal) => Promise<string>;

const { tool, start } = createKit<{ hook: Hook }>();
const quick = { poll: 5 };
const failed = z.object({ status: z.literal('failed') });
// Close to the real time, which `prune` looks at too.
const later = Date.now();
const begun = later - 3_600_000;
const common = { description: 'Works', input: z.string(), needs: ['hook'] } as const;
const tools = {
  work: tool({
    ...common,
    id: 'work',
    name: 'Work',
    run: async ({ deps, signal }) => deps.hook(signal),
  }),
  sure: tool({
    ...common,
    id: 'sure',
    name: 'Sure',
    run: async ({ ask }) => ask('Sure?', z.string()),
  }),
};

// Ends only when the signal aborts.
async function forever(signal: AbortSignal): Promise<string> {
  const { promise, reject } = Promise.withResolvers<string>();
  signal.addEventListener('abort', () => {
    reject(signal.reason);
  });
  return promise;
}

async function offline(): Promise<string> {
  throw new Error('offline');
}

// Only the clock is set by hand. Timers go on, and `vi.waitFor` moves it a little.
function clock(): void {
  vi.useFakeTimers({ toFake: ['Date'], now: begun });
  onTestFinished(() => {
    vi.useRealTimers();
  });
}

function boot(hook: Hook, store: Store = createStore()): App<typeof tools> {
  return start({ tools, deps: { hook }, store, log });
}

// Time passes between the failure of a run and its place in the queue.
function slow(store: Store): Store {
  return {
    ...store,
    set: async (key, value): Promise<void> => {
      await store.set(key, value);
      if (failed.safeParse(value).success) {
        vi.setSystemTime(later);
      }
    },
  };
}

// Waits for a status, and returns when it began.
async function since(
  app: Pick<App<typeof tools>, 'runs'>,
  status: RunInfo['status'],
): Promise<number> {
  return vi.waitFor(async () => {
    const [run] = await app.runs({ status });

    if (!run) {
      throw new Error(`No run is ${status}`);
    }
    return run.time;
  });
}

describe('the time of a run is when its status last changed', () => {
  test('a queued run that is stopped', async () => {
    clock();
    const app = boot(forever);
    const id = await app.queue('work', 'a');
    vi.setSystemTime(later);
    await app.stop(id);

    await expect(app.runs()).resolves.toMatchObject([{ status: 'stopped', time: later }]);
  });

  test('so one that was stopped just now is not old enough to be removed', async () => {
    clock();
    const store = createStore();
    const app = boot(forever, store);
    const id = await app.queue('work', 'a');
    vi.setSystemTime(later);
    await app.stop(id);
    await prune({ store, runs: { age: 60_000, status: ['stopped'] } });

    await expect(app.runs()).resolves.toMatchObject([{ id, status: 'stopped' }]);
  });

  test('a queued run that a worker begins', async () => {
    clock();
    const app = boot(forever);
    await app.queue('work', 'a');
    vi.setSystemTime(later);
    const worker = app.work(quick);

    await expect(since(app, 'running')).resolves.toBeGreaterThanOrEqual(later);

    await worker.stop({ wait: 0 });
  });

  test('a paused run that gets its answer', async () => {
    clock();
    const app = boot(forever);
    const worker = app.work(quick);
    const id = await app.queue('sure', 'a');
    await since(app, 'paused');
    await worker.stop();
    vi.setSystemTime(later);
    await app.answer(id, 'yes');

    await expect(app.runs()).resolves.toMatchObject([{ status: 'queued', time: later }]);
  });

  test('a paused run that a message interrupts', async () => {
    clock();
    const app = chat(mockModel([[{ name: 'nap', input: 'a' }]]));
    const line = { prompt: 'Go', thread: 't' };
    const worker = app.work(quick);
    await app.say('chat', line, { context });
    await since(app, 'paused');
    await worker.stop();
    vi.setSystemTime(later);
    await app.say('chat', { ...line, prompt: 'Wait' }, { context, busy: 'stop' });

    await expect(app.runs()).resolves.toMatchObject([{ status: 'queued', time: later }]);
  });

  test('a failed run that waits for its next try', async () => {
    clock();
    const app = boot(offline, slow(createStore()));
    const worker = app.work(quick);
    await app.queue('work', 'a', { retry: { max: 1, delay: 60_000 } });
    await vi.waitFor(async () => {
      await expect(app.runs()).resolves.toMatchObject([{ status: 'queued', error: 'offline' }]);
    });

    await expect(since(app, 'queued')).resolves.toBeGreaterThanOrEqual(later);

    await worker.stop();
  });

  test('a run that was cut off too often', async () => {
    clock();
    const store = createStore();
    const app = boot(forever, store);
    const worker = app.work(quick);
    await app.queue('work', 'a', { retry: { max: 0 } });
    await since(app, 'running');
    const left = await crashed(store);
    await worker.stop({ wait: 0 });
    vi.setSystemTime(later);
    const next = boot(forever, left);
    const other = next.work(quick);

    await expect(since(next, 'failed')).resolves.toBeGreaterThanOrEqual(later);

    await other.stop();
  });

  test('a run whose process was gone before it could stop it', async () => {
    clock();
    const store = createStore();
    const app = boot(forever, store);
    const worker = app.work(quick);
    const id = await app.queue('work', 'a');
    await since(app, 'running');
    const left = await crashed(store);
    await worker.stop({ wait: 0 });
    vi.setSystemTime(later);
    const next = boot(forever, left);
    await next.stop(id);

    await expect(since(next, 'stopped')).resolves.toBeGreaterThanOrEqual(later);
  });
});

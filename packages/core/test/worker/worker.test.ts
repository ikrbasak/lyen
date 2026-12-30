import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import {
  BusyError,
  NotFoundError,
  ValidationError,
  createEvents,
  createKit,
  createStore,
} from '#src/index';
import { log } from '#test/log';

type Deps = {
  hook: (input: string, signal: AbortSignal) => Promise<string>;
  user: { name: string };
};

const { tool, workflow, start } = createKit<Deps>();
const quick = { poll: 5 };

const work = tool({
  id: 'work',
  name: 'Work',
  description: 'Works',
  input: z.string().min(1),
  needs: ['hook'],
  run: async ({ input, deps, signal }) => deps.hook(input, signal),
});

async function echo(input: string): Promise<string> {
  return input;
}

async function forever(_input: string, signal: AbortSignal): Promise<string> {
  const { promise, reject } = Promise.withResolvers<string>();
  signal.addEventListener('abort', () => {
    reject(signal.reason);
  });
  return promise;
}

async function down(): Promise<never> {
  throw new Error('gone');
}

describe('worker', () => {
  test('a queued run is done by a worker of another app', async () => {
    const shared = { store: createStore(), events: createEvents(), log };
    const from = start({ ...shared, tools: { work }, deps: { hook: forever } });
    const to = start({ ...shared, tools: { work }, deps: { hook: echo } });
    const done = vi.fn<(run: { data: unknown }) => void>();
    const worker = to.work({ done });

    const id = await from.queue('work', 'a');
    await vi.waitFor(() => {
      expect(done).toHaveBeenCalledWith({ id, name: 'work', data: 'a' });
    });
    await worker.stop();

    await expect(from.runs()).resolves.toStrictEqual([]);
    await expect(shared.store.list('')).resolves.toStrictEqual([]);
  });

  test('many workers do each run once', async () => {
    const store = createStore();
    const hook = vi.fn<Deps['hook']>(echo);
    const apps = [1, 2, 3].map(() => start({ store, log, tools: { work }, deps: { hook } }));
    const workers = apps.map((app) => app.work({ ...quick, limit: 4 }));
    const inputs = Array.from({ length: 50 }, (_item, at) => `run ${at}`);
    await Promise.all(inputs.map(async (input) => apps[0]?.queue('work', input)));
    await vi.waitFor(async () => {
      await expect(store.list('')).resolves.toStrictEqual([]);
    });
    await Promise.all(workers.map(async (worker) => worker.stop()));

    expect(hook.mock.calls.map(([input]) => input).toSorted()).toStrictEqual(inputs.toSorted());
  });

  test('an invalid input is not queued, and an id is queued once', async () => {
    const app = start({ tools: { work }, deps: { hook: echo }, log });

    await expect(app.queue('work', '')).rejects.toBeInstanceOf(ValidationError);

    await app.queue('work', 'a', { id: 'one', delay: 1000 });
    await app.queue('work', 'b', { id: 'one' });
    const runs = await app.runs();

    expect(runs).toMatchObject([{ id: 'one', name: 'work', status: 'queued' }]);
    expect(runs[0]?.until).toBeGreaterThan(Date.now());
  });

  test('a run that sleeps holds no place, and repeats nothing', async () => {
    const first = vi.fn<() => Promise<string>>(async () => 'first');
    const nap = tool({
      id: 'nap',
      name: 'Nap',
      description: 'Sleeps',
      input: z.string(),
      needs: [],
      run: async ({ step, sleep }) => {
        const data = await step(first);
        await sleep(60);
        return data;
      },
    });
    const app = start({ tools: { nap, work }, deps: { hook: echo }, log });
    const done: unknown[] = [];
    const worker = app.work({ ...quick, limit: 1, done: ({ data }) => done.push(data) });
    await app.queue('nap', 'a');
    await vi.waitFor(async () => {
      await expect(app.runs()).resolves.toMatchObject([{ status: 'paused' }]);
    });
    await app.queue('work', 'second');
    await vi.waitFor(() => {
      expect(done).toStrictEqual(['second', 'first']);
    });
    await worker.stop();

    expect(first).toHaveBeenCalledTimes(1);
  });

  test('a failed run is tried again from its progress, then given up', async () => {
    const hook = vi.fn<Deps['hook']>(async () => {
      throw new Error('offline');
    });
    const before = vi.fn<() => Promise<string>>(async () => 'ok');
    const flow = workflow({ id: 'flow', name: 'Flow', description: 'Flows', input: z.string() })
      .step(
        tool({
          id: 'before',
          name: 'Before',
          description: 'Comes first',
          input: z.string(),
          needs: [],
          run: before,
        }),
      )
      .step(work);
    const app = start({ workflows: { flow }, deps: { hook }, log });
    const failed = vi.fn<(run: { error: unknown }) => void>();
    const worker = app.work({ ...quick, failed });
    const id = await app.queue('flow', 'a', { retry: { max: 2, delay: 1 } });
    await vi.waitFor(() => {
      expect(failed).toHaveBeenCalledWith({ id, name: 'flow', error: new Error('offline') });
    });
    await worker.stop();

    expect(hook).toHaveBeenCalledTimes(3);
    expect(before).toHaveBeenCalledTimes(1);
    await expect(app.runs()).resolves.toMatchObject([{ id, status: 'failed' }]);

    hook.mockImplementation(echo);

    await expect(app.continue('flow', id)).resolves.toBe('ok');
    await expect(app.runs()).resolves.toStrictEqual([]);
  });

  test('another worker takes over from one that is gone', async () => {
    const real = createStore();
    const store = { ...real };
    const one = start({ store, tools: { work }, deps: { hook: forever }, log });
    const two = start({ store: real, tools: { work }, deps: { hook: echo }, log });
    const first = one.work({ ...quick, lease: 40 });
    const id = await one.queue('work', 'a');
    await vi.waitFor(async () => {
      await expect(two.runs()).resolves.toMatchObject([{ status: 'running' }]);
    });
    const done = vi.fn<(run: { data: unknown }) => void>();
    const second = two.work({ ...quick, lease: 40, done });
    await setTimeout(100);

    expect(done).not.toHaveBeenCalled();

    store.set = down;
    store.list = down;
    await vi.waitFor(() => {
      expect(done).toHaveBeenCalledWith({ id, name: 'work', data: 'a' });
    });
    await Promise.all([first.stop(), second.stop()]);
  });

  test('a person answers a queued run, and a wrong answer does not end it', async () => {
    const ask = tool({
      id: 'ask',
      name: 'Ask',
      description: 'Asks',
      input: z.string(),
      needs: ['user'],
      run: async ({ deps, ask: question }) =>
        `${deps.user.name}: ${await question('Sure?', z.boolean())}`,
    });
    const app = start({ tools: { ask }, context: ['user'], log });
    const done = vi.fn<(run: { data: unknown }) => void>();
    const worker = app.work({ ...quick, done });
    const id = await app.queue('ask', 'a', { context: { user: { name: 'Ada' } } });
    async function waiting(): Promise<void> {
      await vi.waitFor(async () => {
        await expect(app.runs()).resolves.toMatchObject([{ status: 'paused', question: 'Sure?' }]);
      });
    }
    await waiting();
    await app.answer(id, 'maybe');
    await waiting();
    await vi.waitFor(async () => {
      await app.answer(id, true);
    });
    await vi.waitFor(() => {
      expect(done).toHaveBeenCalledWith({ id, name: 'ask', data: 'Ada: true' });
    });
    await worker.stop();

    await expect(app.answer(id, true)).rejects.toBeInstanceOf(NotFoundError);
  });

  test('limits hold for each tool', async () => {
    const now = { active: 0, most: 0 };
    async function hook(input: string): Promise<string> {
      now.active += 1;
      now.most = Math.max(now.most, now.active);
      await setTimeout(5);
      now.active -= 1;
      return input;
    }
    const app = start({ tools: { work }, deps: { hook }, log });
    const worker = app.work({ ...quick, limits: { work: 2 } });
    await Promise.all(['a', 'b', 'c', 'd', 'e'].map(async (input) => app.queue('work', input)));
    await vi.waitFor(async () => {
      await expect(app.runs()).resolves.toStrictEqual([]);
    });
    await worker.stop();

    expect(now.most).toBe(2);
  });

  test('a worker that stops gives its runs back', async () => {
    const store = createStore();
    const one = start({ store, tools: { work }, deps: { hook: forever }, log });
    const worker = one.work(quick);
    const id = await one.queue('work', 'a');
    await vi.waitFor(async () => {
      await expect(one.runs()).resolves.toMatchObject([{ status: 'running' }]);
    });

    await expect(one.continue('work', id)).rejects.toBeInstanceOf(BusyError);

    await worker.stop({ wait: 1 });

    await expect(one.runs()).resolves.toMatchObject([{ id, status: 'queued' }]);
  });

  test('a queued run can be stopped, continued and dropped', async () => {
    const app = start({ tools: { work }, deps: { hook: echo }, log });
    const id = await app.queue('work', 'a', { delay: 1000 });
    await app.stop(id);

    await expect(app.runs()).resolves.toMatchObject([{ status: 'stopped' }]);
    await expect(app.continue('work', id)).resolves.toBe('a');

    const other = await app.queue('work', 'b', { delay: 1000 });
    await app.drop(other);

    await expect(app.runs()).resolves.toStrictEqual([]);
  });

  test('a cron queues one run each time, whatever the number of workers', async () => {
    const store = createStore();
    const hook = vi.fn<Deps['hook']>(echo);
    const crons = [{ id: 'tick', run: 'work', input: 'a', cron: '* * * * *' }] as const;
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 0, 1, 0, 0, 59));
    const apps = [1, 2].map(() => start({ store, tools: { work }, deps: { hook }, log }));
    const workers = apps.map((app) => app.work({ ...quick, crons }));
    await setTimeout(20);

    expect(hook).not.toHaveBeenCalled();

    now.mockReturnValue(Date.UTC(2026, 0, 1, 0, 1));
    await setTimeout(50);

    expect(hook).toHaveBeenCalledTimes(1);

    now.mockReturnValue(Date.UTC(2026, 0, 1, 0, 2));
    await setTimeout(50);
    now.mockRestore();
    await Promise.all(workers.map(async (worker) => worker.stop()));

    expect(hook).toHaveBeenCalledTimes(2);
  });
});

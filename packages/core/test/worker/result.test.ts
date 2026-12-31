import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import {
  FailedError,
  NotFoundError,
  StoppedError,
  SuspendedError,
  createEvents,
  createKit,
  createStore,
} from '#src/index';
import { log } from '#test/log';

type Deps = { hook: (input: string) => Promise<unknown> };

const { tool, start } = createKit<Deps>();
const quick = { poll: 5 };
const minute = 60_000;

const work = tool({
  id: 'work',
  name: 'Work',
  description: 'Works',
  input: z.string(),
  needs: ['hook'],
  run: async ({ input, deps }) => deps.hook(input),
});
const other = tool({ ...work, id: 'other', run: async () => 'other' });
const sure = tool({
  id: 'sure',
  name: 'Sure',
  description: 'Asks first',
  input: z.string(),
  needs: [],
  run: async ({ sleep, ask }) => {
    await sleep(1);
    return ask('Sure?', z.string());
  },
});

async function echo(input: string): Promise<unknown> {
  return { input };
}

async function nothing(): Promise<unknown> {
  return undefined;
}

// Resolves to why a promise rejects.
async function reason(failing: Promise<unknown>): Promise<unknown> {
  const [res] = await Promise.allSettled([failing]);
  return res.status === 'rejected' ? res.reason : undefined;
}

describe('the result of a queued run', () => {
  test('reaches a process that waits, and one that asks later', async () => {
    const shared = { store: createStore(), events: createEvents(), log };
    const from = start({ ...shared, tools: { work }, deps: { hook: echo } });
    const to = start({ ...shared, tools: { work }, deps: { hook: echo } });
    const id = await from.queue('work', 'a');
    const early = from.result('work', id);
    const worker = to.work();

    await expect(early).resolves.toStrictEqual({ input: 'a' });
    await expect(from.result('work', id)).resolves.toStrictEqual({ input: 'a' });

    await worker.stop();

    await expect(from.runs()).resolves.toStrictEqual([]);
  });

  test('arrives without events', async () => {
    const store = createStore();
    const from = start({ store, log, tools: { work }, deps: { hook: echo } });
    const to = start({ store, log, tools: { work }, deps: { hook: echo } });
    const early = from.result('work', await from.queue('work', 'a'));
    const worker = to.work(quick);

    await expect(early).resolves.toStrictEqual({ input: 'a' });

    await worker.stop();
  });

  test('can be nothing', async () => {
    const app = start({ log, tools: { work }, deps: { hook: nothing } });
    const worker = app.work(quick);

    await expect(app.result('work', await app.queue('work', 'a'))).resolves.toBeUndefined();

    await worker.stop();
  });

  test('is an error once no try is left, also in another process', async () => {
    const hook = vi.fn<Deps['hook']>().mockRejectedValue(new Error('The shop is closed'));
    const app = start({ log, tools: { work }, deps: { hook } });
    const id = await app.queue('work', 'a', { retry: { max: 1, delay: 1 } });
    const worker = app.work(quick);
    const error = await reason(app.result('work', id));
    await worker.stop();

    expect(error).toBeInstanceOf(FailedError);
    expect(error).toMatchObject({ id, reason: 'The shop is closed' });
    expect(hook).toHaveBeenCalledTimes(2);
    await expect(app.runs()).resolves.toMatchObject([
      { id, status: 'failed', error: 'The shop is closed' },
    ]);
  });

  test('is a question when a person must answer, but not when the run sleeps', async () => {
    const app = start({ log, tools: { sure } });
    const id = await app.queue('sure', 'a');
    const worker = app.work(quick);
    const error = await reason(app.result('sure', id));

    expect(error).toBeInstanceOf(SuspendedError);
    expect(error).toMatchObject({ id, question: 'Sure?' });

    await app.answer(id, 'yes');

    await expect(app.result('sure', id)).resolves.toBe('yes');

    await worker.stop();
  });

  test('is an error when the run was stopped or dropped', async () => {
    const app = start({ log, tools: { work }, deps: { hook: echo } });
    const ids = [await app.queue('work', 'a'), await app.queue('work', 'b')] as const;
    const early = ids.map(async (id) => reason(app.result('work', id)));
    await app.stop(ids[0]);
    await app.drop(ids[1]);
    const [stopped, dropped] = await Promise.all(early);

    expect(stopped).toBeInstanceOf(StoppedError);
    expect(dropped).toBeInstanceOf(NotFoundError);
  });

  test('is only found under the name of its tool', async () => {
    const app = start({ log, tools: { work, other }, deps: { hook: echo } });
    const id = await app.queue('work', 'a');

    await expect(app.result('other', id)).rejects.toBeInstanceOf(NotFoundError);

    const worker = app.work(quick);
    await app.result('work', id);

    await expect(app.result('other', id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(app.result('work', 'none')).rejects.toBeInstanceOf(NotFoundError);

    await worker.stop();
  });

  test('can be given up, and the run goes on', async () => {
    const app = start({ log, tools: { work }, deps: { hook: echo } });
    const id = await app.queue('work', 'a');
    const stop = new AbortController();
    const early = app.result('work', id, { signal: stop.signal });
    stop.abort(new Error('Enough'));

    await expect(early).rejects.toThrow('Enough');

    const worker = app.work(quick);

    await expect(app.result('work', id)).resolves.toStrictEqual({ input: 'a' });

    await worker.stop();
  });

  test('is removed after its time', async () => {
    const store = createStore();
    const app = start({ store, log, tools: { work }, deps: { hook: echo } });
    const first = app.work(quick);
    const id = await app.queue('work', 'a', { keep: minute });
    await app.result('work', id);
    await first.stop();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + minute + 1);

    await expect(app.result('work', id)).rejects.toBeInstanceOf(NotFoundError);

    const second = app.work(quick);
    await vi.waitFor(async () => {
      await expect(store.list('')).resolves.toStrictEqual([]);
    });
    await second.stop();
    clock.mockRestore();
  });

  test('that cannot be saved does not fail the run', async () => {
    const done = vi.fn<(run: { data: unknown }) => void>();
    const app = start({ log, tools: { work }, deps: { hook: async () => echo } });
    const id = await app.queue('work', 'a');
    const early = app.result('work', id);
    const worker = app.work({ ...quick, done });

    await expect(early).rejects.toBeInstanceOf(NotFoundError);

    await vi.waitFor(() => {
      expect(done).toHaveBeenCalledWith({ id, name: 'work', data: echo });
    });
    await worker.stop();
  });
});

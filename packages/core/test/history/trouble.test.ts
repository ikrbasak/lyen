import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createArchive, createHistory, createKit, createStore } from '#src/index';
import type { Archive, Logger } from '#src/index';
import { crashed } from '#test/crash';
import { log } from '#test/log';

type Hook = () => Promise<string>;

const { tool, start } = createKit<{ hook: Hook }>();

const work = tool({
  id: 'work',
  name: 'Work',
  description: 'Works',
  input: z.string(),
  needs: ['hook'],
  run: async ({ deps, step }) => {
    await step(async () => 'begun');
    return deps.hook();
  },
});

async function fine(): Promise<string> {
  return 'fine';
}

async function hang(): Promise<void> {
  await Promise.withResolvers<undefined>().promise;
}

function skip(): void {
  // Nobody reads it.
}

function hearing(): { readonly lines: unknown[]; readonly log: Logger } {
  const lines: unknown[] = [];
  const own: Logger = {
    debug: skip,
    info: skip,
    error: skip,
    warn: (...args: unknown[]) => {
      lines.push(args.at(-1));
    },
    child: () => own,
  };
  return { lines, log: own };
}

const quick = { poll: 5, lease: 60 };

describe('a history in trouble', () => {
  test('that fails is logged, and the run does not', async () => {
    const own = hearing();
    const archive: Archive = {
      ...createArchive(),
      save: async () => {
        throw new Error('Down');
      },
      check: async () => {
        throw new Error('Down');
      },
    };
    const history = createHistory({ archive, log: own.log });
    const app = start({ tools: { work }, deps: { hook: fine }, history, log });

    await expect(app.run('work', 'a')).resolves.toBe('fine');
    expect(own.lines).toContain('The history was not saved');
    expect([await app.ready()]).toStrictEqual([true]);
    await expect(app.health()).resolves.toMatchObject({
      ok: false,
      checks: [{ id: 'store' }, { id: 'cache' }, { id: 'history', needed: false, ok: false }],
    });
  });

  test('that hangs holds up only the first run, and only for some seconds', async () => {
    vi.useFakeTimers();
    const own = hearing();
    const archive: Archive = { ...createArchive(), save: hang };
    const history = createHistory({ archive, log: own.log });
    const app = start({ tools: { work }, deps: { hook: fine }, history, log });
    const first = app.run('work', 'a');
    await vi.advanceTimersByTimeAsync(5000);

    await expect(first).resolves.toBe('fine');
    await expect(app.run('work', 'b')).resolves.toBe('fine');

    vi.useRealTimers();

    expect(own.lines).toStrictEqual(['The history does not answer, runs no longer wait for it']);
  });

  test('shows a run that was cut off as running, until another worker has finished it', async () => {
    const archive = createArchive();
    const history = createHistory({ archive, log });
    const store = createStore();
    const { promise, reject } = Promise.withResolvers<string>();
    const hook = vi.fn<Hook>(async () => promise);
    const app = start({ tools: { work }, deps: { hook }, store, history, log });
    const worker = app.work(quick);
    const id = await app.queue('work', 'a');
    await vi.waitFor(() => {
      expect(hook).toHaveBeenCalledTimes(1);
    });
    const left = await crashed(store);
    const before = await history.get(id);
    const next = createHistory({ archive, log });
    const other = start({ tools: { work }, deps: { hook: fine }, store: left, history: next, log });
    const second = other.work(quick);
    await other.result('work', id);
    await second.stop();

    expect(before?.status).toBe('running');
    await expect(history.get(id)).resolves.toMatchObject({ status: 'done', began: before?.began });

    reject(new Error('Gone'));
    await worker.stop();
  });

  test('is not changed by a process that has lost a run to another', async () => {
    const archive = createArchive();
    const history = createHistory({ archive, log });
    const store = createStore();
    const { promise, reject } = Promise.withResolvers<string>();
    const hook = vi.fn<Hook>(async () => promise);
    const app = start({ tools: { work }, deps: { hook }, store, history, log });
    const worker = app.work(quick);
    const id = await app.queue('work', 'a');
    await vi.waitFor(() => {
      expect(hook).toHaveBeenCalledTimes(1);
    });
    // As if this process had been asleep for longer than its lease.
    await store.clear('lease/');
    const other = start({
      tools: { work },
      deps: { hook: fine },
      store,
      history: createHistory({ archive, log }),
      log,
    });
    const second = other.work(quick);
    await other.result('work', id);
    await setTimeout(quick.lease * 2);
    reject(new Error('Too late'));
    await Promise.all([worker.stop(), second.stop()]);

    await expect(history.get(id)).resolves.toMatchObject({ status: 'done' });
  });

  test('has the end of a run also if the clock of its worker is behind', async () => {
    const archive = createArchive();
    const history = createHistory({ archive, log });
    const store = createStore();
    const app = start({ tools: { work }, deps: { hook: fine }, store, history, log });
    const id = await app.queue('work', 'a');
    await vi.waitFor(async () => {
      await expect(history.count()).resolves.toStrictEqual({ queued: 1 });
    });
    const row: unknown = await store.get(`run/${id}`);
    const time = Date.now() + 1000;
    await store.set(`run/${id}`, { ...z.looseObject({}).parse(row), time });
    await archive.save({
      runs: [{ id, name: 'work', kind: 'tool', status: 'queued', began: time, time }],
      steps: [],
    });
    const worker = app.work(quick);
    await app.result('work', id);
    await worker.stop();

    await expect(history.get(id)).resolves.toMatchObject({ status: 'done' });
  });
});

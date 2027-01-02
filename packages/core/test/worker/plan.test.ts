import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import {
  NotFoundError,
  ValidationError,
  createArchive,
  createHistory,
  createKit,
  createStore,
} from '#src/index';
import type { Crons, Store } from '#src/index';
import { log } from '#test/log';

type Deps = { hook: (input: string) => Promise<string> };

const { tool, start } = createKit<Deps>();
const quick = { poll: 5 };
const work = tool({
  id: 'work',
  name: 'Work',
  description: 'Works',
  input: z.string().min(1),
  needs: ['hook'],
  run: async ({ input, deps }) => deps.hook(input),
});
const tick = {
  id: 'tick',
  name: 'Tick',
  description: 'Ticks',
  run: 'work',
  input: 'a',
  cron: '* * * * *',
} as const;

function at(minute: number, second = 0): number {
  return Date.UTC(2026, 0, 1, 0, minute, second);
}

async function echo(input: string): Promise<string> {
  return input;
}

type Own = {
  readonly crons: Pick<
    Crons<{ work: typeof work }, object>,
    'get' | 'list' | 'pause' | 'resume' | 'delete'
  >;
  readonly store: Store;
  /** Moves the clock, and gives the workers time to see it. */
  readonly go: (minute: number) => Promise<void>;
} & AsyncDisposable;

async function open(hook: Deps['hook']): Promise<Own> {
  const store = createStore();
  const now = vi.spyOn(Date, 'now').mockReturnValue(at(0, 30));
  const apps = [1, 2].map(() => start({ store, tools: { work }, deps: { hook }, log }));
  const workers = apps.map((app) => app.work(quick));
  const { crons } = start({ store, tools: { work }, deps: { hook }, log });
  await setTimeout(20);
  await crons.set(tick);
  return {
    crons,
    store,
    go: async (minute): Promise<void> => {
      now.mockReturnValue(at(minute));
      await setTimeout(60);
    },
    [Symbol.asyncDispose]: async (): Promise<void> => {
      now.mockRestore();
      await Promise.all(workers.map(async (worker) => worker.stop()));
    },
  };
}

describe('schedules added while workers run', () => {
  test('fire once for all workers', async () => {
    const hook = vi.fn<Deps['hook']>(echo);
    await using own = await open(hook);

    expect(hook).not.toHaveBeenCalled();

    await own.go(1);

    expect(hook).toHaveBeenCalledTimes(1);

    await own.go(2);

    expect(hook).toHaveBeenCalledTimes(2);
  });

  test('do not fire while they are paused, nor later for that time', async () => {
    const hook = vi.fn<Deps['hook']>(echo);
    await using own = await open(hook);
    await own.crons.pause('tick');
    await own.go(3);
    await own.crons.resume('tick');
    await setTimeout(60);

    expect(hook).not.toHaveBeenCalled();

    await own.go(4);

    expect(hook).toHaveBeenCalledTimes(1);
  });

  test('do not fire after they were deleted, and leave nothing behind', async () => {
    const hook = vi.fn<Deps['hook']>(echo);
    await using own = await open(hook);
    await own.go(1);
    await own.crons.delete('tick');
    await own.go(2);

    expect(hook).toHaveBeenCalledTimes(1);
    await expect(own.store.list('')).resolves.toStrictEqual([]);
  });

  test('a schedule can run now, also while it is paused', async () => {
    const history = createHistory({ archive: createArchive(), log });
    const app = start({ tools: { work }, deps: { hook: echo }, history, log });
    await app.crons.set(tick);
    await app.crons.pause('tick');
    const id = await app.crons.run('tick');
    const worker = app.work(quick);
    await app.result('work', id);
    await worker.stop();

    await expect(app.crons.get('tick')).resolves.not.toHaveProperty('last');
    await expect(history.list({ tags: { cron: 'tick' } })).resolves.toMatchObject([{ id }]);
    await expect(app.crons.get('other')).resolves.toBeUndefined();
    await expect(app.crons.run('other')).rejects.toThrow(NotFoundError);
  });

  test('a schedule says when it last came by itself, and with which run', async () => {
    const hook = vi.fn<Deps['hook']>(echo);
    await using own = await open(hook);
    await own.go(1);
    const last = { time: at(1), run: 'tick/2026-01-01T00:01:00.000Z' };

    await expect(own.crons.get('tick')).resolves.toMatchObject({ last });
    await expect(own.crons.list()).resolves.toMatchObject([{ last }]);
  });

  test('a new version of a schedule replaces the old one, and stays paused', async () => {
    const app = start({ tools: { work }, deps: { hook: echo }, log });
    await app.crons.set(tick);

    await expect(app.crons.list()).resolves.toMatchObject([{ ...tick, paused: false }]);

    await app.crons.pause('tick');
    await app.crons.set({ ...tick, input: 'b', zone: 'Europe/Paris' });

    await expect(app.crons.list()).resolves.toStrictEqual([
      { ...tick, input: 'b', zone: 'Europe/Paris', paused: true, next: undefined },
    ]);
  });

  test('a schedule for a tool that this app does not have is left to others', async () => {
    const store = createStore();
    const hook = vi.fn<Deps['hook']>(echo);
    const other = tool({ ...work, id: 'other' });
    const now = vi.spyOn(Date, 'now').mockReturnValue(at(0, 30));
    await start({ store, tools: { other }, deps: { hook }, log }).crons.set({
      ...tick,
      id: 'other',
      run: 'other',
    });
    const app = start({ store, tools: { work }, deps: { hook }, log });
    await app.crons.set(tick);
    const worker = app.work(quick);
    await setTimeout(20);
    now.mockReturnValue(at(1));
    await vi.waitFor(() => {
      expect(hook).toHaveBeenCalledTimes(1);
    });
    now.mockRestore();
    await worker.stop();

    expect(hook).toHaveBeenCalledTimes(1);
  });

  test('a bad schedule, a bad input and an unknown id are errors', async () => {
    const app = start({ tools: { work }, deps: { hook: echo }, log });

    await expect(app.crons.set({ ...tick, cron: 'never' })).rejects.toThrow('Invalid cron');
    await expect(app.crons.set({ ...tick, input: '' })).rejects.toBeInstanceOf(ValidationError);
    await expect(app.crons.pause('tick')).rejects.toBeInstanceOf(NotFoundError);
    await expect(app.crons.resume('tick')).rejects.toBeInstanceOf(NotFoundError);
    await expect(app.crons.delete('tick')).resolves.toBeUndefined();
    await expect(app.crons.list()).resolves.toStrictEqual([]);
  });
});

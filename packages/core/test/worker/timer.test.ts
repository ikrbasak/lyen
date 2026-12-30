import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createKit, createStore } from '#src/index';
import { log } from '#test/log';

type Deps = { hook: (input: string) => Promise<string> };

const { tool, start } = createKit<Deps>();
const quick = { poll: 5 };

const work = tool({
  id: 'work',
  name: 'Work',
  description: 'Works',
  input: z.string(),
  needs: ['hook'],
  run: async ({ input, deps }) => deps.hook(input),
});

async function echo(input: string): Promise<string> {
  return input;
}

describe('crons of a worker', () => {
  test('a cron queues one run each time, whatever the number of workers', async () => {
    const store = createStore();
    const hook = vi.fn<Deps['hook']>(echo);
    const crons = [
      {
        id: 'tick',
        name: 'Tick',
        description: 'Ticks',
        run: 'work',
        input: 'a',
        cron: '* * * * *',
      },
    ] as const;
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 0, 1, 0, 0, 59));
    const apps = [1, 2].map(() => start({ store, tools: { work }, deps: { hook }, log }));
    const workers = apps.map((app) => app.work({ ...quick, crons }));
    await setTimeout(20);

    expect(hook).not.toHaveBeenCalled();

    now.mockReturnValue(Date.UTC(2026, 0, 1, 0, 1));
    await vi.waitFor(() => {
      expect(hook).toHaveBeenCalledTimes(1);
    });
    await setTimeout(50);

    expect(hook).toHaveBeenCalledTimes(1);

    now.mockReturnValue(Date.UTC(2026, 0, 1, 0, 2));
    await vi.waitFor(() => {
      expect(hook).toHaveBeenCalledTimes(2);
    });
    await setTimeout(50);
    now.mockRestore();
    await Promise.all(workers.map(async (worker) => worker.stop()));

    expect(hook).toHaveBeenCalledTimes(2);
  });

  test('a bad schedule fails at once, and so does an id used twice', () => {
    const app = start({ tools: { work }, deps: { hook: echo }, log });
    const cron = {
      id: 'tick',
      name: 'Tick',
      description: 'Ticks',
      run: 'work',
      input: 'a',
      cron: '* * * * *',
    } as const;

    expect(() => app.work({ crons: [{ ...cron, cron: 'never' }] })).toThrow('Invalid cron');
    expect(() => app.work({ crons: [cron, cron] })).toThrow('same id');
  });
});

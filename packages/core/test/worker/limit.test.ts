import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createKit, createStore } from '#src/index';
import type { App, Store } from '#src/index';
import { log } from '#test/log';

type Mail = { readonly to: string; readonly text: string };
type Deps = { hook: (input: Mail) => Promise<string> };

const { tool, start } = createKit<Deps>();
const quick = { poll: 5 };
const minute = 60_000;

const mail = tool({
  id: 'mail',
  name: 'Mail',
  description: 'Sends a mail',
  input: z.object({ to: z.string(), text: z.string() }),
  needs: ['hook'],
  run: async ({ input, deps }) => deps.hook(input),
});

// Knows how many runs were active at once, in all and for each person.
function count(): { readonly hook: Deps['hook']; readonly most: Record<string, number> } {
  const now: Record<string, number> = {};
  const most: Record<string, number> = {};
  function add(key: string, change: number): void {
    now[key] = (now[key] ?? 0) + change;
    most[key] = Math.max(most[key] ?? 0, now[key]);
  }
  return {
    most,
    hook: async ({ to }): Promise<string> => {
      add('all', 1);
      add(to, 1);
      await setTimeout(8);
      add('all', -1);
      add(to, -1);
      return to;
    },
  };
}

function mails(to: string, size: number): readonly Mail[] {
  return Array.from({ length: size }, (_item, at) => ({ to, text: String(at) }));
}

function three(store: Store, hook: Deps['hook']): readonly App<{ mail: typeof mail }, object>[] {
  return [1, 2, 3].map(() => start({ store, tools: { mail }, deps: { hook }, log }));
}

describe('limits across workers', () => {
  test('a total holds for all workers, and leaves nothing behind', async () => {
    const store = createStore();
    const { hook, most } = count();
    const apps = three(store, hook);
    const workers = apps.map((app) => app.work({ ...quick, limits: { mail: { total: 2 } } }));
    await Promise.all(
      mails('ada', 12).map(async (input) => apps[0]?.queue('mail', input, { keep: 0 })),
    );
    await vi.waitFor(async () => {
      await expect(store.list('')).resolves.toStrictEqual([]);
    });
    await Promise.all(workers.map(async (worker) => worker.stop()));

    expect(most).toMatchObject({ all: 2 });
  });

  test('a key gives each customer a limit, and one does not hold up another', async () => {
    const store = createStore();
    const never = Promise.withResolvers<string>();
    const hook = vi.fn<Deps['hook']>(async ({ to }) => to);
    hook.mockReturnValueOnce(never.promise);
    const [app] = three(store, hook);
    const worker = app?.work({
      ...quick,
      limits: { mail: { total: 1, key: ({ input }) => input.to } },
    });
    await Promise.all(mails('ada', 5).map(async (input) => app?.queue('mail', input)));
    await vi.waitFor(() => {
      expect(hook).toHaveBeenCalledTimes(1);
    });
    const id = await app?.queue('mail', { to: 'bob/1', text: 'hi' });

    await expect(app?.result('mail', String(id))).resolves.toBe('bob/1');
    expect(hook.mock.calls.filter(([{ to }]) => to === 'ada')).toHaveLength(1);

    never.resolve('ada');
    await vi.waitFor(async () => {
      await expect(app?.runs()).resolves.toStrictEqual([]);
    });
    await worker?.stop();
  });

  test('a rate holds for all workers in any window of time', async () => {
    const store = createStore();
    const times: number[] = [];
    const apps = three(store, async ({ to }) => {
      times.push(Date.now());
      return to;
    });
    const rate = { max: 3, per: 400 };
    const workers = apps.map((app) => app.work({ ...quick, limits: { mail: { rate } } }));
    await Promise.all(mails('ada', 10).map(async (input) => apps[0]?.queue('mail', input)));
    await vi.waitFor(
      async () => {
        await expect(apps[0]?.runs()).resolves.toStrictEqual([]);
      },
      { timeout: 4000 },
    );
    await Promise.all(workers.map(async (worker) => worker.stop()));
    const gaps = times.slice(rate.max).map((time, at) => time - Number(times[at]));

    expect(times).toHaveLength(10);
    // A start is counted a moment before the tool runs.
    expect(Math.min(...gaps)).toBeGreaterThan(rate.per - 200);
  });

  test('going on after an answer or a sleep is not a start', async () => {
    const nap = tool({
      id: 'nap',
      name: 'Nap',
      description: 'Sleeps, then asks',
      input: z.string(),
      needs: [],
      run: async ({ sleep, ask }) => {
        await sleep(1);
        return ask('Sure?', z.string());
      },
    });
    const app = start({ tools: { nap }, log });
    const worker = app.work({ ...quick, limits: { nap: { rate: { max: 1, per: minute } } } });
    const id = await app.queue('nap', 'a');

    await expect(app.result('nap', id)).rejects.toMatchObject({ question: 'Sure?' });

    await app.answer(id, 'yes');

    await expect(app.result('nap', id)).resolves.toBe('yes');

    await worker.stop();
  });

  test('a run that must wait does not use up its tries', async () => {
    const store = createStore();
    const [app] = three(store, async ({ to }) => to);
    const rate = { max: 1, per: 60 };
    const worker = app?.work({ ...quick, limits: { mail: { rate } } });
    const ids = await Promise.all(
      mails('ada', 4).map(async (input) => app?.queue('mail', input, { retry: { max: 0 } })),
    );
    const results = await Promise.all(ids.map(async (id) => app?.result('mail', String(id))));
    await worker?.stop();

    expect(results).toStrictEqual(['ada', 'ada', 'ada', 'ada']);
  });

  test('many waiting runs are not read again and again', async () => {
    const base = createStore();
    const get = vi.fn<Store['get']>(async (key) => base.get(key));
    const [app] = three({ ...base, get }, async ({ to }) => to);
    await Promise.all(mails('ada', 50).map(async (input) => app?.queue('mail', input)));
    const rate = { max: 1, per: minute };
    const worker = app?.work({ ...quick, limits: { mail: { rate } } });
    await setTimeout(300);
    await worker?.stop();

    // Each of them must be read once to know that it has to wait.
    expect(get.mock.calls.length).toBeLessThan(400);
    await expect(app?.runs()).resolves.toHaveLength(49);
  });

  test('old starts are removed', async () => {
    const store = createStore();
    const [app] = three(store, async ({ to }) => to);
    const limits = { mail: { rate: { max: 5, per: 1 } } };
    const first = app?.work({ ...quick, limits });
    const id = await app?.queue('mail', { to: 'ada', text: 'hi' }, { keep: 0 });
    await vi.waitFor(async () => {
      await expect(app?.runs()).resolves.toStrictEqual([]);
    });
    await first?.stop();
    const second = app?.work({ ...quick, limits });
    await vi.waitFor(async () => {
      await expect(store.list('')).resolves.toStrictEqual([]);
    });
    await second?.stop();

    expect(id).toBeTypeOf('string');
  });

  test('a limit that lets nothing through is an error', () => {
    const [app] = three(createStore(), async ({ to }) => to);

    expect(() => app?.work({ limits: { mail: { total: 0 } } })).toThrow('limit of "mail"');
    expect(() => app?.work({ limits: { mail: { rate: { max: 1.5, per: 5 } } } })).toThrow(
      'limit of "mail"',
    );
  });
});

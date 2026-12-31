import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { ValidationError, createKit, createStore } from '#src/index';
import { log } from '#test/log';

type Deps = { hook: (input: string) => Promise<string>; user: { name: string } };

const { tool, workflow, topic, start } = createKit<Deps>();
const quick = { poll: 5 };

const paid = topic({
  id: 'paid',
  name: 'Paid',
  description: 'An order was paid',
  data: z.object({ order: z.string(), total: z.number() }),
});
const work = tool({
  id: 'work',
  name: 'Work',
  description: 'Works',
  input: z.string().min(1),
  needs: ['hook', 'user'],
  run: async ({ input, deps }) => deps.hook(`${deps.user.name} ${input}`),
});
const order = tool({
  id: 'order',
  name: 'Order',
  description: 'Waits for a payment',
  input: z.string(),
  needs: [],
  run: async ({ input, wait }) => wait(paid, { match: { order: input } }),
});
const about = { name: 'Receipt', description: 'Mails a receipt' };

async function echo(input: string): Promise<string> {
  return input;
}

describe('events that people send', () => {
  test('an event starts one run for each trigger that wants it', async () => {
    const store = createStore();
    const hook = vi.fn<Deps['hook']>(echo);
    const apps = [1, 2].map(() => {
      const app = start({ store, log, tools: { work }, deps: { hook }, context: ['user'] });
      app.on(paid, {
        ...about,
        id: 'receipt',
        run: 'work',
        when: ({ total }) => total > 5,
        input: (data) => data.order,
        context: (data) => ({ user: { name: data.order } }),
      });
      return app;
    });
    const workers = apps.map((app) => app.work(quick));
    await apps[0]?.send(paid, { order: 'a', total: 9 });
    await apps[0]?.send(paid, { order: 'b', total: 1 });
    // The tool does not take an empty text.
    await apps[0]?.send(paid, { order: '', total: 9 });
    await apps[0]?.send(paid, { order: 'c', total: 9 });
    await vi.waitFor(async () => {
      await expect(store.list('')).resolves.toStrictEqual([]);
    });
    await Promise.all(workers.map(async (worker) => worker.stop()));

    expect(hook.mock.calls.flat().toSorted()).toStrictEqual(['a a', 'c c']);
  });

  test('a queued run waits for the event that matches', async () => {
    const store = createStore();
    const app = start({ store, tools: { order }, log });
    const done = vi.fn<(run: { data: unknown }) => void>();
    const worker = app.work({ ...quick, done });
    const id = await app.queue('order', 'a', { keep: 0 });
    await vi.waitFor(async () => {
      await expect(app.runs()).resolves.toMatchObject([
        { status: 'paused', question: { type: 'wait', topic: 'paid' } },
      ]);
    });
    await app.send(paid, { order: 'b', total: 1 });
    await app.send(paid, { order: 'a', total: 2 });
    await vi.waitFor(() => {
      expect(done).toHaveBeenCalledWith({ id, name: 'order', data: { order: 'a', total: 2 } });
    });
    await vi.waitFor(async () => {
      await expect(store.list('')).resolves.toStrictEqual([]);
    });
    await worker.stop();
  });

  test('no event is lost, however close it is to the pause', async () => {
    const store = createStore();
    const app = start({ store, tools: { order }, log });
    const seen: unknown[] = [];
    const worker = app.work({ ...quick, limit: 50, done: ({ data }) => seen.push(data) });
    const names = Array.from({ length: 40 }, (_item, at) => `o${at}`);
    await Promise.all(names.map(async (name) => app.queue('order', name)));
    for (const name of names) {
      await vi.waitFor(
        async () => {
          const list = await store.list('wait/');

          expect(JSON.stringify(list)).toContain(`"${name}"`);
        },
        { interval: 1 },
      );
      await app.send(paid, { order: name, total: 1 });
    }
    await vi.waitFor(() => {
      expect(seen).toHaveLength(names.length);
    });
    await worker.stop();
  });

  test('a wait ends without an event when its time is over', async () => {
    const flow = workflow({ id: 'flow', name: 'Flow', description: 'Flows', input: z.string() })
      .wait(paid, { match: ({ input }) => ({ order: input }), timeout: 20 })
      .map(({ data }) => `${data.data}: ${JSON.stringify(data.event)}`);
    const app = start({ workflows: { flow }, log });
    const done = vi.fn<(run: { data: unknown }) => void>();
    const worker = app.work({ ...quick, done });
    const id = await app.queue('flow', 'a');
    await vi.waitFor(() => {
      expect(done).toHaveBeenCalledWith({ id, name: 'flow', data: 'a: undefined' });
    });

    await expect(app.run('flow', 'b')).resolves.toBe('b: undefined');

    await worker.stop();
  });

  test('a run without a worker gets its event too', async () => {
    const store = createStore();
    const app = start({ store, tools: { order }, log });
    const worker = app.work(quick);
    const run = app.run('order', 'a');
    await vi.waitFor(async () => {
      await expect(store.list('wait/')).resolves.toHaveLength(1);
    });
    await app.send(paid, { order: 'a', total: 3 });

    await expect(run).resolves.toStrictEqual({ order: 'a', total: 3 });

    await worker.stop();
  });

  test('invalid data is not sent, and a trigger id is used once', async () => {
    const app = start({ tools: { order }, log });
    const receipt = { ...about, id: 'receipt', run: 'order', input: () => 'a' } as const;
    app.on(paid, receipt);

    expect(() => {
      app.on(paid, receipt);
    }).toThrow('Two triggers have the id "receipt"');
    // @ts-expect-error the total is missing
    await expect(app.send(paid, { order: 'a' })).rejects.toBeInstanceOf(ValidationError);
  });
});

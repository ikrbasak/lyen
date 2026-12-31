import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createKit, createStore, mockModel } from '#src/index';
import type { Agent, Store } from '#src/index';
import { item } from '#src/run/item';
import { progress, turnof } from '#src/run/progress';
import { log } from '#test/log';

type Deps = { page: (count: number) => Promise<string> };

const { agent, tool, workflow, start } = createKit<Deps>();
const text = 'x'.repeat(1000);

// Counts what is written, as a database would get it.
function counting(): { readonly store: Store; readonly sizes: number[] } {
  const base = createStore();
  const sizes: number[] = [];
  const store: Store = {
    ...base,
    set: async (key, value) => {
      sizes.push(JSON.stringify(value).length);
      await base.set(key, value);
    },
  };
  return { store, sizes };
}

const read = tool({
  id: 'read',
  name: 'Read',
  description: 'Reads a page',
  input: z.object({ count: z.number() }),
  needs: ['page'],
  run: async ({ input, deps }) => deps.page(input.count),
});

function reader(steps: number, limit = 100): Agent<Deps, 'page', string> {
  const calls = Array.from({ length: steps }, (_item, count) => [
    { name: 'read', input: { count } },
  ]);
  return agent({
    id: 'reader',
    name: 'Reader',
    description: 'Reads many pages',
    instructions: '',
    model: mockModel([...calls, 'Done']),
    tools: { read },
    limit: { steps: limit },
  });
}

// What is left after a crash. Leases would run out after a while.
async function crashed(store: Store): Promise<Store> {
  const copy = createStore();
  const list = await store.list('');
  await Promise.all(list.map(async ({ key, value }) => copy.set(key, value)));
  await copy.clear('lease/');
  return copy;
}

describe('saving progress', () => {
  test('a long run writes each message once, however many steps it has', async () => {
    const { store, sizes } = counting();
    const deps = { page: async (): Promise<string> => text };
    const app = start({ agents: { reader: reader(40) }, deps, store, log });
    await app.run('reader', 'Read all');
    const total = sizes.reduce((sum, size) => sum + size, 0);

    // The pages have 40,000 characters. Saving all of it at each step would take a million.
    expect(total).toBeLessThan(200_000);
    await expect(store.list('')).resolves.toStrictEqual([]);
  });

  test('a run goes on from its log with all that was said', async () => {
    const store = createStore();
    const deps = { page: async (count: number): Promise<string> => `page ${count}` };
    const first = start({ agents: { reader: reader(3, 2) }, deps, store, log });
    await Promise.allSettled([first.run('reader', 'Read all', { id: 'one' })]);
    const second = start({ agents: { reader: reader(0) }, deps, store, log });
    const res = await second.continue('reader', 'one');

    expect(res).toMatchObject({ text: 'Done', steps: 3 });
    expect(res.messages.map(({ role }) => role)).toStrictEqual([
      'assistant',
      'tool',
      'assistant',
      'tool',
      'assistant',
    ]);
    expect(JSON.stringify(res.messages)).toMatch(/page 0.*page 1/u);
  });

  test('a new run with an old id does not go on from the old one', async () => {
    const store = createStore();
    const seen: number[] = [];
    const work = tool({
      id: 'work',
      name: 'Work',
      description: 'Works',
      input: z.number(),
      needs: [],
      run: async ({ input, step }) => {
        seen.push(await step(async () => input));
        await step(async () => input);
        throw new Error('Stop');
      },
    });
    const app = start({ tools: { work }, store, log });
    await Promise.allSettled([app.run('work', 1, { id: 'one' })]);
    await Promise.allSettled([app.run('work', 2, { id: 'one' })]);
    await Promise.allSettled([app.continue('work', 'one')]);

    expect(seen).toStrictEqual([1, 2, 2]);
  });

  test('data that a later step changes in place is saved as it was, and as it became', async () => {
    const store = createStore();
    const about = { description: 'Counts', needs: [] } as const;
    const input = z.custom<{ count: number }>();
    const one = tool({
      ...about,
      id: 'one',
      name: 'One',
      input,
      run: async ({ input: data }) => Object.assign(data, { count: data.count + 1 }),
    });
    const two = tool({ ...one, id: 'two' });
    const flow = workflow({ id: 'flow', name: 'Flow', description: 'Counts', input })
      .step(one)
      .step(two)
      .ask(() => 'Go on?', z.string());
    const app = start({ workflows: { flow }, store, log });
    await Promise.allSettled([app.run('flow', { count: 0 }, { id: 'one' })]);

    await expect(app.resume('flow', 'one', 'yes')).resolves.toStrictEqual({
      data: { count: 2 },
      answer: 'yes',
    });
  });

  test('saved data can have any names', async () => {
    const store = createStore();
    const odd = { '#': 'a:0', list: [{ '#': 'b:1' }] };
    const work = tool({
      id: 'work',
      name: 'Work',
      description: 'Works',
      input: z.string(),
      needs: [],
      run: async ({ step, ask }) => {
        const data = await step(async () => odd);
        await ask(odd, z.string());
        return data;
      },
    });
    const app = start({ tools: { work }, store, log });
    await Promise.allSettled([app.run('work', 'a', { id: 'one' })]);

    await expect(app.resume('work', 'one', 'yes')).resolves.toStrictEqual(odd);
  });

  test('a run whose progress is gone does not start over', async () => {
    const store = createStore();
    const deps = { page: async (count: number): Promise<string> => `page ${count}` };
    const app = start({ agents: { reader: reader(3, 2) }, deps, store, log });
    await Promise.allSettled([app.run('reader', 'Read all', { id: 'one' })]);
    await store.clear('log/');

    await expect(app.continue('reader', 'one')).rejects.toThrow('progress of run one is missing');
  });

  test('a crash after an answer does not use the answer again', async () => {
    const store = createStore();
    const begun = Promise.withResolvers<string>();
    const over = Promise.withResolvers<string>();
    const work = tool({
      id: 'work',
      name: 'Work',
      description: 'Works',
      input: z.string(),
      needs: ['page'],
      run: async ({ step, ask, deps }) => {
        const first = await ask('First?', z.string());
        await step(async () => 'done');
        await deps.page(0);
        return [first, await ask('Second?', z.string())];
      },
    });
    async function page(): Promise<string> {
      begun.resolve('begun');
      return over.promise;
    }
    const app = start({ tools: { work }, deps: { page }, store, log });
    const worker = app.work({ poll: 5 });
    await app.queue('work', 'a', { id: 'one' });

    await expect(app.result('work', 'one')).rejects.toMatchObject({ question: 'First?' });

    await app.answer('one', 'yes');
    await begun.promise;
    const copy = await crashed(store);
    over.resolve('over');
    await worker.stop();
    const later = start({ tools: { work }, deps: { page }, store: copy, log });
    const other = later.work({ poll: 5 });

    await expect(later.result('work', 'one')).rejects.toMatchObject({ question: 'Second?' });

    await other.stop();
  });

  test('a nudge that was read before a crash is not read again', async () => {
    const store = createStore();
    const disk = { copy: store };
    const page = vi.fn<Deps['page']>(async () => {
      disk.copy = await crashed(store);
      return 'page';
    });
    const app = start({ agents: { reader: reader(3) }, deps: { page }, store, log });
    page.mockImplementationOnce(async () => {
      await app.nudge('one', 'Hurry');
      return 'page';
    });
    await app.run('reader', 'Read all', { id: 'one' });
    const later = start({ agents: { reader: reader(0) }, deps: { page }, store: disk.copy, log });
    const { messages } = await later.continue('reader', 'one');

    expect(messages.filter(({ role }) => role === 'user')).toHaveLength(1);
  });

  test('a process that was replaced does not disturb the new one', async () => {
    const store = createStore();
    const saved = progress(store);
    const from = turnof();
    const first = saved.open({ id: 'one', from, last: from, next: 0 });
    await first([item({ value: 'a' })], []);
    const reached = z
      .object({
        last: z.string(),
        next: z.number(),
        state: z.array(z.object({ value: z.string() })),
      })
      .parse((await saved.read('one'))(from));
    const second = saved.open({ id: 'one', from, ...reached });
    await second([...reached.state, item({ value: 'new' })], []);
    await first([item({ value: 'x' }), item({ value: 'y' })], []);

    expect((await saved.read('one'))(from)?.state).toStrictEqual([
      { value: 'a' },
      { value: 'new' },
    ]);
  });
});

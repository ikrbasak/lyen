import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import {
  DeclinedError,
  createArchive,
  createHistory,
  createKit,
  createMemory,
  createStore,
  mockModel,
  priced,
} from '#src/index';
import type { History, HistoryOptions, PastDetails, Tracer } from '#src/index';
import { log } from '#test/log';

const { tool, agent, workflow, start } = createKit();

const about = { name: 'Test', description: 'Tests' };
const order = z.object({ id: z.string() });

const find = tool({
  id: 'find',
  ...about,
  input: order,
  needs: [],
  run: async ({ input }) => ({ order: input.id }),
});

const broken = tool({
  id: 'broken',
  ...about,
  input: order,
  needs: [],
  run: async () => {
    throw new Error('Out of stock');
  },
});

const sure = tool({
  id: 'sure',
  ...about,
  input: order,
  needs: [],
  run: async ({ ask }) => ask('Sure?', z.boolean()),
});

const refuse = tool({
  id: 'refuse',
  ...about,
  input: order,
  needs: [],
  run: async () => {
    throw new DeclinedError('refuse');
  },
});

const slow = tool({
  id: 'slow',
  ...about,
  input: order,
  needs: [],
  run: async ({ signal }) => setTimeout(6e4, undefined, { signal }),
});

const input = { id: '7' };

function remember(opts: Partial<HistoryOptions> = {}): History {
  return createHistory({ archive: createArchive(), log, ...opts });
}

async function only(history: History): Promise<PastDetails | undefined> {
  const [run] = await history.list();
  return history.get(run?.id ?? '');
}

// Matches any of its kind.
const time: unknown = expect.any(Number);
const text: unknown = expect.any(String);

describe('the history of an app', () => {
  test('has a run that has ended, with its labels and steps, but without content', async () => {
    const history = remember();
    const app = start({ tools: { look: find }, history, log });
    const id = crypto.randomUUID();
    await app.run('look', input, { id, tags: { plan: 'pro' } });
    const run = await history.get(id);

    expect(run).toStrictEqual({
      id,
      name: 'look',
      kind: 'tool',
      status: 'done',
      began: time,
      time,
      tags: { plan: 'pro' },
      usage: { input: 0, output: 0 },
      steps: [
        {
          id: text,
          run: id,
          name: 'find',
          kind: 'tool',
          status: 'done',
          began: time,
          time,
        },
      ],
    });
  });

  test('has who an agent talked with, what its models used, and which step called which', async () => {
    const history = remember();
    const model = priced(mockModel([[{ name: 'find', input }], 'Here']), {
      input: 100_000,
      output: 200_000,
    });
    const store = createStore();
    const chat = agent({
      id: 'helper',
      ...about,
      instructions: 'Help',
      model,
      tools: { find },
      memory: createMemory({ store }),
    });
    await start({ agents: { chat }, store, history, log }).run('chat', {
      prompt: 'Hi',
      user: 'ada',
      thread: 't1',
    });
    const run = await only(history);
    const names = new Map(run?.steps.map(({ id, name }) => [id, name]));

    expect(run).toMatchObject({
      name: 'chat',
      kind: 'agent',
      user: 'ada',
      thread: 't1',
      usage: { input: 20, output: 10, cost: 4 },
    });
    expect(
      run?.steps.map(({ name, kind, parent = '' }) => [name, kind, names.get(parent)]),
    ).toStrictEqual([
      ['helper', 'agent', undefined],
      [model.id, 'model', 'helper'],
      ['find', 'tool', 'helper'],
      [model.id, 'model', 'helper'],
    ]);
  });

  test('has why a run failed, and that one was declined', async () => {
    const history = remember();
    const app = start({ tools: { broken, refuse }, history, log });
    await Promise.allSettled([app.run('broken', input), app.run('refuse', input)]);
    const runs = await history.list();

    expect(
      Object.fromEntries(runs.map(({ name, status, error }) => [name, [status, error]])),
    ).toStrictEqual({
      broken: ['failed', 'Out of stock'],
      refuse: ['stopped', 'Tool "refuse" was declined'],
    });
  });

  test('follows one run from its pause to its end', async () => {
    const history = remember({ content: true });
    const app = start({ tools: { sure }, history, log });
    const id = crypto.randomUUID();
    await Promise.allSettled([app.run('sure', input, { id, tags: { plan: 'pro' } })]);
    const paused = await history.get(id);
    await app.resume('sure', id, true);
    const done = await history.get(id);

    expect(paused).toMatchObject({ status: 'paused', input, question: 'Sure?' });
    expect(done).toMatchObject({ status: 'done', data: true, tags: { plan: 'pro' } });
    expect(done?.began).toBe(paused?.began);
    expect(done?.steps.map(({ status }) => status)).toStrictEqual(['paused', 'done']);
    await expect(history.list()).resolves.toHaveLength(1);
  });

  test('shows a run while it is active, and that it was stopped', async () => {
    const history = remember();
    const app = start({ tools: { slow }, history, log });
    const id = crypto.randomUUID();
    const work = app.run('slow', input, { id });
    await vi.waitFor(async () => {
      await expect(history.count()).resolves.toStrictEqual({ running: 1 });
    });
    await Promise.allSettled([app.stop(id), work]);

    await expect(history.count()).resolves.toStrictEqual({ stopped: 1 });
  });

  test('has queued runs, what workers did with them, and each try', async () => {
    const history = remember();
    const app = start({ tools: { find, broken }, history, log });
    const id = await app.queue('find', input);
    await vi.waitFor(async () => {
      await expect(history.count()).resolves.toStrictEqual({ queued: 1 });
    });
    const bad = await app.queue('broken', input, { retry: { max: 1, delay: 0 } });
    const worker = app.work();
    await Promise.allSettled([app.result('find', id), app.result('broken', bad)]);
    await worker.stop();
    const failed = await history.get(bad);

    await expect(history.get(id)).resolves.toMatchObject({ status: 'done' });
    expect([failed?.status, failed?.steps.length]).toStrictEqual(['failed', 2]);
  });

  test('has a queued run that was stopped, and one that was dropped', async () => {
    const history = remember();
    const app = start({ tools: { find }, history, log });
    const [one, two] = [await app.queue('find', input), await app.queue('find', input)];
    await app.stop(one);
    await app.drop(two);

    await vi.waitFor(async () => {
      await expect(history.count()).resolves.toStrictEqual({ stopped: 2 });
    });
  });

  test('can be read by another process, which sees the same', async () => {
    const archive = createArchive();
    await start({ tools: { find }, history: remember({ archive }), log }).run('find', input);

    await expect(remember({ archive }).list({ status: 'done' })).resolves.toHaveLength(1);
  });

  test('leaves the tracer of the app as it was', async () => {
    const names: string[] = [];
    const inside: string[] = [];
    const trace: Tracer = {
      start: ({ name, parent }) => {
        names.push(`${name} ${parent === undefined}`);
        return {
          end: (): void => {
            names.push('end');
          },
          fail: (): void => {
            names.push('fail');
          },
          within: async <TData>(work: () => Promise<TData>): Promise<TData> => {
            inside.push(name);
            return work();
          },
        };
      },
    };
    const both = workflow({ ...about, id: 'flow', input: order }).step(find);
    const history = remember();
    await start({ workflows: { both }, trace, history, log }).run('both', input);
    const run = await only(history);

    expect(names).toStrictEqual(['flow true', 'find false', 'end', 'end']);
    expect(inside).toStrictEqual(['flow', 'find']);
    expect(run?.kind).toBe('workflow');
    expect(run?.steps).toHaveLength(2);
  });
});

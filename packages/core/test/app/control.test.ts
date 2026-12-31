import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import {
  BusyError,
  LimitError,
  NotFoundError,
  StoppedError,
  createKit,
  createStore,
  mockModel,
} from '#src/index';
import type { Entry, Store } from '#src/index';
import { log } from '#test/log';
import { paused } from '#test/pause';

type Deps = { hook: (input: string) => Promise<string> };

const { tool, agent, workflow, start } = createKit<Deps>();
const work = tool({
  id: 'work',
  name: 'work',
  description: 'work',
  input: z.string(),
  needs: ['hook'],
  run: async ({ input, deps }) => deps.hook(input),
});
const call = [{ name: 'work', input: 'a' }];

describe('run control', () => {
  test('a nudge reaches a working agent before its next step', async () => {
    const model = mockModel([call, 'Done']);
    const chat = agent({
      id: 'chat',
      name: 'chat',
      description: 'chat',
      model,
      instructions: '',
      tools: { work },
    });
    const app = start({
      agents: { chat },
      deps: {
        hook: async () => {
          await app.nudge('one', 'Hurry');
          return 'ok';
        },
      },
      log,
    });
    await app.run('chat', 'Go', { id: 'one' });

    expect(model.requests[1]?.messages.map(({ role }) => role)).toStrictEqual([
      'user',
      'assistant',
      'tool',
      'user',
    ]);
    expect(model.requests[1]?.messages.at(-1)?.content).toBe('Hurry');
  });

  test('a nudge during the last answer gets an answer too', async () => {
    const chat = agent({
      id: 'chat',
      name: 'chat',
      description: 'chat',
      model: mockModel(['First', 'Second']),
      instructions: '',
    });
    const app = start({ agents: { chat }, log });
    const stream = app.stream('chat', 'Go');
    for await (const text of stream.text()) {
      await app.nudge(stream.id, `More than ${text}`);
      break;
    }

    await expect(stream.result).resolves.toMatchObject({ text: 'Second' });
  });

  test('a stopped run continues and repeats nothing that finished', async () => {
    const model = mockModel([call, 'Done']);
    const chat = agent({
      id: 'chat',
      name: 'chat',
      description: 'chat',
      model,
      instructions: '',
      tools: { work },
    });
    const seen: string[] = [];
    const ended: Promise<void>[] = [];
    const app = start({
      agents: { chat },
      deps: {
        hook: async (input) => {
          seen.push(input);
          ended.push(app.stop('one'));
          return 'ok';
        },
      },
      log,
    });

    await expect(app.run('chat', 'Go', { id: 'one' })).rejects.toThrow(StoppedError);

    await Promise.all(ended);

    await expect(app.runs()).resolves.toMatchObject([
      { id: 'one', name: 'chat', status: 'stopped' },
    ]);

    await app.nudge('one', 'Be brief');

    await expect(app.continue('chat', 'one')).resolves.toMatchObject({ text: 'Done', steps: 2 });
    expect(seen).toStrictEqual(['a']);
    expect(model.requests[1]?.messages.at(-1)?.content).toBe('Be brief');
    await expect(app.runs()).resolves.toStrictEqual([]);
  });

  test('another process continues a run that a crash cut off', async () => {
    const store = createStore();
    const disk: { copy: readonly Entry[] } = { copy: [] };
    const model = mockModel([call, 'Done']);
    const chat = agent({
      id: 'chat',
      name: 'chat',
      description: 'chat',
      model,
      instructions: '',
      tools: { work },
    });
    const never = Promise.withResolvers<string>();
    const begun = Promise.withResolvers<boolean>();
    const old = start({
      agents: { chat },
      store,
      deps: {
        hook: async () => {
          disk.copy = await store.list('');
          begun.resolve(true);
          return never.promise;
        },
      },
      log,
    });
    void old.run('chat', 'Go', { id: 'one' });
    await begun.promise;
    const later = createStore();
    for (const { key, value } of disk.copy) {
      await later.set(key, value);
    }
    const app = start({ agents: { chat }, store: later, deps: { hook: async () => 'ok' }, log });

    await expect(app.runs()).resolves.toMatchObject([{ status: 'running' }]);
    await expect(app.continue('chat', 'one')).resolves.toMatchObject({ text: 'Done' });
    expect(model.requests).toHaveLength(2);
  });

  test('a failed workflow continues at the stage that failed', async () => {
    const hook = vi
      .fn<Deps['hook']>()
      .mockResolvedValueOnce('a')
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue('b');
    const flow = workflow({ id: 'flow', name: 'flow', description: 'flow', input: z.string() })
      .step(work)
      .map(({ data }) => `${data}!`)
      .step(work);
    const app = start({ workflows: { flow }, deps: { hook }, log });

    await expect(app.run('flow', 'a', { id: 'one' })).rejects.toThrow('down');
    await expect(app.continue('flow', 'one')).resolves.toBe('b');
    expect(hook.mock.calls).toStrictEqual([['a'], ['a!'], ['a!']]);
  });

  test('continuing after a limit gives a new allowance', async () => {
    const model = mockModel([call, 'Done']);
    const chat = agent({
      id: 'chat',
      name: 'chat',
      description: 'chat',
      model,
      instructions: '',
      tools: { work },
      limit: { steps: 1 },
    });
    const app = start({ agents: { chat }, deps: { hook: async () => 'ok' }, log });

    await expect(app.run('chat', 'Go', { id: 'one' })).rejects.toThrow(LimitError);
    await expect(app.continue('chat', 'one')).resolves.toMatchObject({ text: 'Done', steps: 2 });
  });

  test('a retry repeats only what failed', async () => {
    let tries = 0;
    const model = mockModel([
      call,
      (): never => {
        throw new Error('overloaded');
      },
      'Done',
    ]);
    const chat = agent({
      id: 'chat',
      name: 'chat',
      description: 'chat',
      model,
      instructions: '',
      tools: { work },
      retry: { max: 1 },
    });
    const app = start({
      agents: { chat },
      deps: {
        hook: async () => {
          tries += 1;
          return 'ok';
        },
      },
      log,
    });

    await expect(app.run('chat', 'Go')).resolves.toMatchObject({ text: 'Done' });
    expect(tries).toBe(1);
  });

  test('parallel progress is never written out of order', async () => {
    const inner = createStore();
    const seen: number[] = [];
    let writes = 0;
    const store: Store = {
      ...inner,
      set: async (key, value) => {
        const copy = structuredClone(value);
        writes += 1;
        const mine = writes;
        // The first writes are the slowest.
        await setTimeout(10 / mine);
        seen.push(mine);
        await inner.set(key, copy);
      },
    };
    const flow = workflow({
      id: 'flow',
      name: 'flow',
      description: 'flow',
      input: z.array(z.string()),
    }).each(work);
    const app = start({ workflows: { flow }, store, deps: { hook: async (input) => input }, log });
    await app.run('flow', ['a', 'b', 'c', 'd']);

    expect(seen.length).toBeGreaterThan(1);
    expect(seen).toStrictEqual(seen.toSorted((left, right) => left - right));
    await expect(app.runs()).resolves.toStrictEqual([]);
  });

  test('an invalid answer leaves the run paused, and dropping forgets it', async () => {
    const sure = tool({
      id: 'sure',
      name: 'sure',
      description: 'sure',
      input: z.string(),
      needs: [],
      run: async ({ ask }) => ask('Sure?', z.boolean()),
    });
    const app = start({ tools: { sure }, log });
    const { id } = await paused(app.run('sure', ''));

    await expect(app.resume('sure', id, 'maybe')).rejects.toThrow('Invalid');
    await expect(app.runs()).resolves.toMatchObject([{ status: 'paused', question: 'Sure?' }]);

    await app.drop(id);

    await expect(app.resume('sure', id, true)).rejects.toThrow(NotFoundError);
    await expect(app.nudge(id, 'x')).rejects.toThrow(NotFoundError);
    await expect(app.stop(id)).rejects.toThrow(NotFoundError);
  });

  test('an active run cannot be started or dropped again', async () => {
    const gate = Promise.withResolvers<string>();
    const app = start({ tools: { work }, deps: { hook: async () => gate.promise }, log });
    const run = app.run('work', '', { id: 'one' });

    await expect(app.run('work', '', { id: 'one' })).rejects.toThrow(BusyError);
    await expect(app.continue('work', 'one')).rejects.toThrow(BusyError);
    await expect(app.drop('one')).rejects.toThrow(BusyError);

    gate.resolve('ok');

    await expect(run).resolves.toBe('ok');
  });
});

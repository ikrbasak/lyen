import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import {
  LimitError,
  cached,
  createCache,
  createKit,
  createMemory,
  createStore,
  judge,
  mockModel,
  visible,
} from '#src/index';
import type { Agent, App, Goal, Judgment, Memory, MockModel } from '#src/index';
import { log } from '#test/log';
import { paused } from '#test/pause';

type Deps = { check: (text: string) => Promise<boolean> };

const { tool, agent, start } = createKit<Deps>();
const about = { id: 'chat', name: 'Chat', description: 'Answers', instructions: 'Be kind.' };
const yes = '{"reached":true,"missing":""}';
const no = '{"reached":false,"missing":"The price"}';

type Chat = Agent<Deps, never, string>;

function chat(model: MockModel, goal: Goal<Record<never, never>, string>): Chat {
  return agent({ ...about, model, goal });
}

function verdict(reached: boolean, missing: string): Judgment {
  return reached ? { reached } : { reached, missing };
}

function app(own: Chat): App<{ chat: Chat }> {
  return start({ agents: { chat: own }, log });
}

function last(model: MockModel, at: number): unknown {
  return model.requests[at]?.messages.at(-1);
}

const file = tool({
  id: 'file',
  name: 'File',
  description: 'Reads a file',
  input: z.string(),
  needs: [],
  run: async ({ input }) => `text of ${input}`,
});

describe('goal', () => {
  test('goes on with what is missing until the judge is content', async () => {
    const model = mockModel(['A chair', 'A chair for $5']);
    const judging = mockModel([no, yes]);
    const goal = { text: 'Name a product and its price', judge: judging };
    const res = await app(chat(model, goal)).run('chat', 'Hi');

    expect(res).toMatchObject({ text: 'A chair for $5', goal: { reached: true, tries: 2 } });
    expect(res.steps).toBe(2);
    expect(res.usage).toStrictEqual({ input: 40, output: 20, cached: 0 });
    expect(model.requests[0]?.messages[1]).toStrictEqual({
      role: 'system',
      content: 'Your goal: Name a product and its price',
    });
    expect(last(model, 1)).toStrictEqual({
      role: 'user',
      content: 'This does not reach your goal yet. What is missing: The price',
      from: 'goal',
    });
  });

  test('the judge sees what the tools returned, and what the agent said', async () => {
    const model = mockModel([[{ name: 'file', input: 'a' }], 'Read it']);
    const judging = mockModel([yes]);
    const goal = { text: 'Read a', judge: [judging] };
    const own = agent({ ...about, model, tools: { file }, goal });
    await start({ agents: { chat: own }, log }).run('chat', 'Please');
    const seen = JSON.stringify(last(judging, 0));

    expect(seen).toContain('Please');
    expect(seen).toContain('text of a');
    expect(seen).toContain('Read it');
    expect(judging.requests[0]).toMatchObject({ choice: 'none', settings: { temperature: 0 } });
  });

  test('says what is missing when the tries run out', async () => {
    const model = mockModel(['a', 'b']);
    const goal = { text: 'Anything', judge: mockModel([no, no]), tries: 2 };
    const res = await app(chat(model, goal)).run('chat', 'Hi');

    expect(res).toMatchObject({
      text: 'b',
      goal: { reached: false, missing: 'The price', tries: 2 },
    });
  });

  test('an agent that calls it learns that the goal was missed', async () => {
    const inner = chat(mockModel(['a']), {
      text: 'Anything',
      judge: () => ({ reached: false, missing: 'All' }),
      tries: 1,
    });
    const model = mockModel([[{ name: 'inner', input: { prompt: 'Go' } }], 'Sorry']);
    const boss = agent({ ...about, id: 'boss', model, tools: { inner } });
    await start({ agents: { boss }, log }).run('boss', 'Hi');

    expect(last(model, 1)).toMatchObject({
      content: [{ data: { answer: 'a', missing: 'All' }, failed: false }],
    });
  });

  test('a function can judge the checked output with its own deps', async () => {
    const check = vi.fn<Deps['check']>(async (text) => text === 'good');
    const own = agent({
      ...about,
      model: mockModel(['no json', '{"code":"bad"}', '{"code":"good"}']),
      output: z.object({ code: z.string() }),
      needs: ['check'],
      goal: {
        text: ({ run }) => `Pass the tests of ${run.id}`,
        judge: async ({ data, deps, goal }) => verdict(await deps.check(data.code), goal),
      },
    });
    const res = await start({ agents: { chat: own }, deps: { check }, log }).run('chat', 'Hi', {
      id: 'one',
    });

    expect(res).toMatchObject({ data: { code: 'good' }, steps: 3, goal: { tries: 2 } });
    expect(check.mock.calls).toStrictEqual([['bad'], ['good']]);
    expect(JSON.stringify(res.messages)).toContain('missing: Pass the tests of one');
  });

  test.each(['{}', 'Yes!', '{"reached":"true"}'])(
    'the verdict %j is an error, and is paid for',
    async (text) => {
      const judging = mockModel([text, yes]);
      const run = app(chat(mockModel(['a']), { text: 'Anything', judge: judging }));

      await expect(run.run('chat', 'Hi', { id: 'one' })).rejects.toThrow('did not say');
      await expect(run.continue('chat', 'one')).resolves.toMatchObject({
        goal: { reached: true, tries: 1 },
        steps: 1,
        usage: { input: 30 },
      });
    },
  );

  test('what the judge uses counts towards the limit', async () => {
    const goal = { text: 'Anything', judge: mockModel([no, yes]) };
    const model = mockModel(['a', 'b']);
    const own = agent({ ...about, model, goal, limit: { tokens: 30 } });
    const run = app(own);

    await expect(run.run('chat', 'Hi', { id: 'one' })).rejects.toThrow(LimitError);
    expect(model.requests).toHaveLength(1);
    await expect(run.continue('chat', 'one')).resolves.toMatchObject({ text: 'b' });
  });

  test('a refused answer does not come back from a cache in the next try', async () => {
    const inner = mockModel(['a', 'b']);
    const model = cached(inner, { cache: createCache(), ttl: 60_000 });
    const judging = mockModel([no, yes, no, yes]);
    const own = agent({ ...about, model, goal: { text: 'Anything', judge: judging } });
    const run = start({ agents: { chat: own }, log });

    await expect(run.run('chat', 'Hi')).resolves.toMatchObject({ text: 'b', goal: { tries: 2 } });
    expect(inner.requests).toHaveLength(2);
    // An equal run gets both tries from the cache, in the same order.
    await expect(run.run('chat', 'Hi')).resolves.toMatchObject({ text: 'b', goal: { tries: 2 } });
    expect(inner.requests).toHaveLength(2);
  });

  test('a run that goes on keeps the verdicts it has', async () => {
    const ask = tool({
      id: 'ask',
      name: 'Ask',
      description: 'Asks',
      input: z.string(),
      needs: [],
      run: async (ctx) => ctx.ask('Which?', z.string()),
    });
    const judging = mockModel([no, no]);
    const model = mockModel(['a', [{ name: 'ask', input: '' }], 'b']);
    const goal = { text: 'Anything', judge: judging, tries: 2 };
    const own = agent({ ...about, model, tools: { ask }, goal });
    const run = start({ agents: { chat: own }, log });
    const { id } = await paused(run.run('chat', 'Hi'));

    await expect(run.resume('chat', id, 'this')).resolves.toMatchObject({
      text: 'b',
      goal: { reached: false, tries: 2 },
    });
    expect(judging.requests).toHaveLength(2);
  });

  test('a verdict that was saved is not asked for again', async () => {
    const memory = createMemory({ store: createStore() });
    const save = vi.fn<Memory['save']>().mockRejectedValueOnce(new Error('disk full'));
    const judging = mockModel([yes]);
    const goal = { text: 'Anything', judge: judging };
    const own = agent({ ...about, model: mockModel(['a']), memory: { ...memory, save }, goal });
    const run = app(own);

    await expect(run.run('chat', { prompt: 'Hi', thread: 't' }, { id: 'one' })).rejects.toThrow(
      'disk full',
    );
    await expect(run.continue('chat', 'one')).resolves.toMatchObject({ goal: { tries: 1 } });
    expect(judging.requests).toHaveLength(1);
  });

  test('memory keeps only the last answer, not the judge', async () => {
    const memory = createMemory({ store: createStore() });
    const model = mockModel([[{ name: 'file', input: 'a' }], 'bad', 'good']);
    const goal = { text: 'Anything', judge: mockModel([no, yes]) };
    const own = agent({ ...about, model, memory, tools: { file }, goal });
    const res = await start({ agents: { chat: own }, log }).run('chat', {
      prompt: 'Hi',
      thread: 't',
    });

    expect(res.messages).toHaveLength(5);
    await expect(memory.read('t')).resolves.toMatchObject([
      { role: 'user', content: 'Hi' },
      { role: 'assistant' },
      { role: 'tool' },
      { role: 'assistant', content: [{ text: 'good' }] },
    ]);
  });

  test('a nudge while the judge thinks is read, and the new answer judged', async () => {
    const model = mockModel(['a', 'b']);
    const seen = vi.fn<(text: string, id: string) => Promise<void>>();
    const own = chat(model, {
      text: 'Anything',
      tries: 1,
      judge: async ({ text, run }) => {
        await seen(text, run.id);
        return { reached: true };
      },
    });
    const running = app(own);
    seen.mockImplementationOnce(async (_text, id) => running.nudge(id, 'More'));

    await expect(running.run('chat', 'Hi')).resolves.toMatchObject({ text: 'b' });
    expect(last(model, 1)).toStrictEqual({ role: 'user', content: 'More' });
    expect(seen.mock.calls.map(([text]) => text)).toStrictEqual(['a', 'b']);
  });

  test('the judge sees the text after the guards, and a block ends the run', async () => {
    const seen = vi.fn<(text: string) => void>();
    const rule = { id: 'rule', name: 'Rule', rule: 'Insults', on: ['output'] } as const;
    const block = judge({ ...rule, model: mockModel(['{"block":true,"reason":"Rude"}']) });
    const goal: Goal<Record<never, never>, string> = {
      text: 'Anything',
      judge: ({ text }) => {
        seen(text);
        return { reached: true };
      },
    };
    const clean = agent({
      ...about,
      model: mockModel(['a\u{200B}b']),
      goal,
      guards: [visible(['output'])],
    });
    const rude = agent({ ...about, id: 'rude', model: mockModel(['x']), goal, guards: [block] });
    const running = start({ agents: { clean, rude }, log });
    await running.run('clean', 'Hi');

    await expect(running.run('rude', 'Hi')).rejects.toThrow('Rude');
    expect(seen.mock.calls).toStrictEqual([['ab']]);
  });

  test('a stopped judge is asked again later', async () => {
    const busy = vi.fn<(id: string) => Promise<void>>();
    const own = chat(mockModel(['a']), {
      text: 'Anything',
      judge: async ({ run }) => {
        await busy(run.id);
        return { reached: true };
      },
    });
    const running = app(own);
    busy.mockImplementationOnce(async (id) => {
      void running.stop(id);
      await setTimeout(1);
    });

    await expect(running.run('chat', 'Hi', { id: 'one' })).rejects.toThrow('was stopped');
    await expect(running.continue('chat', 'one')).resolves.toMatchObject({ goal: { tries: 1 } });
  });
});

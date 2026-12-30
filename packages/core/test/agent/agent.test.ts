import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { LimitError, createKit, mockModel } from '#src/index';
import type { Model } from '#src/index';
import { log } from '#test/log';
import { paused } from '#test/pause';

type Deps = {
  db: { find(id: string): Promise<string> };
  mail: { send(to: string): Promise<string> };
};

const { tool, agent, start } = createKit<Deps>();
const db: Deps['db'] = { find: async (id) => `Ada ${id}` };
const user = tool({
  id: 'get-user',
  name: 'get-user',
  description: 'Finds a user',
  input: z.object({ id: z.string() }),
  needs: ['db'],
  run: async ({ input, deps }) => deps.db.find(input.id),
});
const down: Model = {
  id: 'down',
  stream: () => ({
    [Symbol.asyncIterator]: () => ({
      next: async (): Promise<never> => {
        throw new Error('overloaded');
      },
    }),
  }),
};

describe('agent', () => {
  test('answers with text and counts usage', async () => {
    const model = mockModel(['Hello there']);
    const chat = agent({
      id: 'chat',
      name: 'chat',
      description: 'chat',
      model,
      instructions: 'Be kind.',
    });
    const res = await start({ agents: { chat }, log }).run('chat', 'Hi');

    expect(res).toMatchObject({ data: 'Hello there', text: 'Hello there', steps: 1 });
    expect(res.usage).toStrictEqual({ input: 10, output: 5, cached: 0 });
    expect(model.requests[0]?.messages).toStrictEqual([
      { role: 'system', content: 'Be kind.' },
      { role: 'user', content: 'Hi' },
    ]);
  });

  test('describes its tools, runs them and reads the results', async () => {
    const model = mockModel([[{ name: 'user', input: { id: '7' } }], 'It is Ada.']);
    const support = agent({
      id: 'support',
      name: 'support',
      description: 'support',
      model,
      instructions: '',
      tools: { user },
    });
    const res = await start({ agents: { support }, deps: { db }, log }).run('support', 'Who is 7?');

    expect(res).toMatchObject({ data: 'It is Ada.', steps: 2 });
    expect(model.requests[0]?.tools).toMatchObject([
      { name: 'user', description: 'Finds a user', input: { required: ['id'] } },
    ]);
    expect(model.requests[1]?.messages.at(-1)).toMatchObject({
      role: 'tool',
      content: [{ name: 'user', data: 'Ada 7', failed: false }],
    });
  });

  test('tells the model about bad input, unknown tools and errors', async () => {
    const calls = [
      { name: 'user', input: { id: 7 } },
      { name: 'constructor', input: {} },
      { name: 'user', input: { id: 'x' } },
    ];
    const model = mockModel([calls, 'Sorry.']);
    const support = agent({
      id: 'support',
      name: 'support',
      description: 'support',
      model,
      instructions: '',
      tools: { user },
    });
    const find = vi.fn<Deps['db']['find']>().mockRejectedValue(new Error('db is down'));
    await start({ agents: { support }, deps: { db: { find } }, log }).run('support', 'Hi');

    expect(model.requests[1]?.messages.at(-1)).toMatchObject({
      content: [
        {
          failed: true,
          data: 'Invalid input for tool "get-user": Invalid input: expected string, received number',
        },
        { failed: true, data: 'Unknown tool: constructor' },
        { failed: true, data: 'db is down' },
      ],
    });
  });

  test('a subagent is a tool, and its caller sees only the answer', async () => {
    const inner = mockModel([[{ name: 'user', input: { id: '1' } }], 'Ada']);
    const outer = mockModel([[{ name: 'finder', input: { prompt: 'Find 1' } }], 'Found Ada']);
    const finder = agent({
      id: 'finder',
      name: 'finder',
      description: 'finder',
      model: inner,
      instructions: '',
      tools: { user },
    });
    const boss = agent({
      id: 'boss',
      name: 'boss',
      description: 'boss',
      model: outer,
      instructions: '',
      tools: { finder },
    });
    const stream = start({ agents: { boss }, deps: { db }, log }).stream('boss', 'Go');
    const paths = await Array.fromAsync(stream, (event) => `${event.type} ${event.path.join('.')}`);

    expect(paths).toContain('text boss.finder');
    expect(paths).toContain('start boss.finder.user');
    expect(outer.requests[1]?.messages.at(-1)).toMatchObject({ content: [{ data: 'Ada' }] });
  });

  test('streams only its own text', async () => {
    const inner = mockModel(['hidden']);
    const outer = mockModel([[{ name: 'helper', input: { prompt: '' } }], 'one two']);
    const helper = agent({
      id: 'helper',
      name: 'helper',
      description: 'helper',
      model: inner,
      instructions: '',
    });
    const boss = agent({
      id: 'boss',
      name: 'boss',
      description: 'boss',
      model: outer,
      instructions: '',
      tools: { helper },
    });
    const stream = start({ agents: { boss }, log }).stream('boss', 'Go');

    await expect(Array.fromAsync(stream.text())).resolves.toStrictEqual(['one ', 'two']);
  });

  test('gives the model another try when the output does not fit', async () => {
    const model = mockModel(['no json', '{"age":"x"}', '{"age":36}']);
    const output = z.object({ age: z.number() });
    const reader = agent({
      id: 'reader',
      name: 'reader',
      description: 'reader',
      model,
      instructions: '',
      output,
    });
    const res = await start({ agents: { reader }, log }).run('reader', 'Age?');

    expect(res.data).toStrictEqual({ age: 36 });
    expect(res.steps).toBe(3);
    expect(model.requests[0]?.format).toMatchObject({ type: 'object', required: ['age'] });
  });

  test('stops at its limit', async () => {
    const model = mockModel(
      Array.from({ length: 5 }, () => [{ name: 'user', input: { id: '1' } }]),
    );
    const limit = { steps: 2 };
    const busy = agent({
      id: 'busy',
      name: 'busy',
      description: 'busy',
      model,
      instructions: '',
      tools: { user },
      limit,
    });

    await expect(
      start({ agents: { busy }, deps: { db }, log }).run('busy', 'Go'),
    ).rejects.toBeInstanceOf(LimitError);
    expect(model.requests).toHaveLength(2);
  });

  test('falls back to the next model', async () => {
    const chat = agent({
      id: 'chat',
      name: 'chat',
      description: 'chat',
      model: [down, mockModel(['ok'])],
      instructions: '',
    });
    const alone = agent({
      id: 'alone',
      name: 'alone',
      description: 'alone',
      model: down,
      instructions: '',
    });
    const app = start({ agents: { chat, alone }, log });

    await expect(app.run('chat', 'Hi')).resolves.toMatchObject({ data: 'ok' });
    await expect(app.run('alone', 'Hi')).rejects.toThrow('overloaded');
  });

  test('pauses for approval two levels down, and repeats nothing', async () => {
    const send = vi.fn<Deps['mail']['send']>(async (to) => `sent to ${to}`);
    const find = vi.fn<Deps['db']['find']>(async () => 'Ada');
    const mail = tool({
      id: 'mail',
      name: 'mail',
      description: 'mail',
      input: z.object({ to: z.string() }),
      needs: ['mail'],
      approve: true,
      run: async ({ input, deps }) => deps.mail.send(input.to),
    });
    const inner = mockModel([
      [
        { name: 'user', input: { id: '1' } },
        { name: 'mail', input: { to: 'ada' } },
      ],
      'Sent',
    ]);
    const outer = mockModel([[{ name: 'writer', input: { prompt: 'Write' } }], 'All done']);
    const writer = agent({
      id: 'writer',
      name: 'writer',
      description: 'writer',
      model: inner,
      instructions: '',
      tools: { user, mail },
    });
    const boss = agent({
      id: 'boss',
      name: 'boss',
      description: 'boss',
      model: outer,
      instructions: '',
      tools: { writer },
    });
    const app = start({ agents: { boss }, deps: { db: { find }, mail: { send } }, log });
    const { id, question } = await paused(app.run('boss', 'Go'));

    expect(question).toStrictEqual({
      type: 'approval',
      tool: 'mail',
      name: 'mail',
      description: 'mail',
      input: { to: 'ada' },
    });
    await expect(app.resume('boss', id, true)).resolves.toMatchObject({ data: 'All done' });
    expect(find).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(outer.requests).toHaveLength(2);
    expect(inner.requests).toHaveLength(2);
  });

  test('plan can change the tools and model of a step', async () => {
    const other = mockModel(['from other']);
    const chat = agent({
      id: 'chat',
      name: 'chat',
      description: 'chat',
      model: mockModel([]),
      instructions: '',
      tools: { user },
      plan: () => ({ model: other, tools: [], choice: 'none' }),
    });
    const res = await start({ agents: { chat }, deps: { db }, log }).run('chat', 'Hi');

    expect(res.data).toBe('from other');
    expect(other.requests[0]).toMatchObject({ tools: [], choice: 'none' });
  });
});

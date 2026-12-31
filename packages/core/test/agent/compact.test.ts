import { describe, expect, test } from 'vitest';
import { createMemory, createStore, mockModel } from '#src/index';
import type { HostedTool, Turn } from '#src/index';
import { crashed } from '#test/crash';
import { log } from '#test/log';
import { about, kit, later, load, page, results, seen, sent, steps } from '#test/long';

const { agent, skill, start } = kit;
const compact = { tokens: 6000 };
const tools = { load };

function again(input: unknown): Turn {
  return [{ name: 'reread', input }];
}

describe('compact', () => {
  test('shortens old results in large steps, and saves them whole', async () => {
    const model = mockModel(steps(10));
    const chat = agent({ ...about, model, tools, compact });
    const res = await start({ agents: { chat }, log }).run('chat', 'Go');

    expect(model.requests.map((req) => seen(req))).toStrictEqual([
      '',
      'p0',
      'p0 p1',
      'p0 p1 p2',
      'p0 p1 p2 p3',
      'p0 p1 p2 p3 p4',
      '- - - p3 p4 p5',
      '- - - p3 p4 p5 p6',
      '- - - p3 p4 p5 p6 p7',
      '- - - - - - p6 p7 p8',
      '- - - - - - p6 p7 p8 p9',
    ]);
    expect(JSON.stringify(res.messages)).not.toContain('Shortened');
    expect(res.messages).toHaveLength(21);
  });

  test('gives the same requests after a crash or a stop', async () => {
    const store = createStore();
    const whole = mockModel(steps(10));
    const early = mockModel(steps(10).slice(0, 8));
    const late = mockModel(steps(10).slice(8));
    const [one, two] = [whole, early].map((model) =>
      start({ agents: { chat: agent({ ...about, model, tools, compact }) }, store, log }),
    );
    await one?.run('chat', 'Go');

    await expect(two?.run('chat', 'Go', { id: 'cut' })).rejects.toThrow('no turn 9');

    const copy = await crashed(store);
    const other = agent({ ...about, model: late, tools, compact });
    await start({ agents: { chat: other }, store: copy, log }).continue('chat', 'cut');

    expect(late.requests.map((req) => seen(req))).toStrictEqual(
      whole.requests.slice(8).map((req) => seen(req)),
    );
  });

  test('leaves errors, loaded skills and short results alone', async () => {
    const know = skill({
      id: 'know',
      name: 'Know',
      description: 'Knows',
      instructions: page('how'),
    });
    const first = [
      { name: 'skill', input: { name: 'know' } },
      { name: 'load', input: 'bad' },
      { name: 'load', input: 'p' },
    ];
    const model = mockModel([first, ...steps(8)]);
    const chat = agent({ ...about, model, tools, skills: { know }, compact });
    await start({ agents: { chat }, log }).run('chat', 'Go');
    const last = results(sent(model, 9));

    expect(last[0]?.data).toMatchObject({ instructions: page('how') });
    expect(last[1]?.data).toBe(page('bad'));
    expect(last[2]?.data).toContain('Shortened');
  });

  test('the model can read a result again, in parts', async () => {
    const text = 'y'.repeat(25_000);
    const long = kit.tool({ ...load, id: 'long', name: 'Long', run: async () => text });
    const model = mockModel([
      [{ name: 'long', input: 'a' }],
      again({ call: '1-0' }),
      again({ call: '1-0', from: 20_000 }),
      again({ call: 'none' }),
      again({ call: 1 }),
      'Done',
    ]);
    const chat = agent({ ...about, model, tools: { long }, compact });
    const { messages } = await start({ agents: { chat }, log }).run('chat', 'Go');

    expect(results(messages).slice(1)).toMatchObject([
      { data: { text: text.slice(0, 20_000), length: 25_000, next: 20_000 } },
      { data: { text: text.slice(20_000), length: 25_000 } },
      { failed: true, data: 'There is no result of this call' },
      { failed: true },
    ]);
  });

  test('results of background calls are shortened too, and can be read again', async () => {
    const model = mockModel([
      [{ name: 'later', input: 'b' }],
      ...steps(7).slice(0, -1),
      [{ name: 'reread', input: { call: '1-0' } }],
      'Done',
    ]);
    const chat = agent({ ...about, model, tools: { load, later }, compact });
    const res = await start({ agents: { chat }, log }).run('chat', 'Go');
    const news = sent(model, 8).filter((message) => 'from' in message);

    expect(news).toHaveLength(1);
    expect(news[0]?.content).toContain('Shortened');
    expect(news[0]?.content).toContain('Results of background calls');
    expect(res.messages.at(-2)).toMatchObject({ content: [{ data: { text: page('b') } }] });
  });

  test('covers earlier runs of a conversation', async () => {
    const model = mockModel([...steps(4), ...steps(4)]);
    const memory = createMemory({ store: createStore() });
    const chat = agent({ ...about, model, tools, memory, compact });
    const app = start({ agents: { chat }, log });
    await app.run('chat', { prompt: 'One', thread: 't' });
    await app.run('chat', { prompt: 'Two', thread: 't' });

    expect(model.requests.map((req) => seen(req)).slice(5)).toStrictEqual([
      'p0 p1 p2 p3',
      'p0 p1 p2 p3 p0',
      '- - - p3 p0 p1',
      '- - - p3 p0 p1 p2',
      '- - - p3 p0 p1 p2 p3',
    ]);
    expect(JSON.stringify(await memory.read('t'))).not.toContain('Shortened');
  });

  test('a judge gets no more than the agent', async () => {
    const judge = mockModel(['{"reached": true, "missing": ""}']);
    const goal = { text: 'Read all', judge };
    const chat = agent({ ...about, model: mockModel(steps(10)), tools, compact, goal });
    await start({ agents: { chat }, log }).run('chat', 'Go');
    const asked = JSON.stringify(judge.requests);

    expect(asked.match(/Shortened/gu)).toHaveLength(6);
    expect(asked).toContain('p9:');
  });

  test('works with a search, and its name cannot be taken', async () => {
    const model = mockModel(['Hi']);
    const chat = agent({ ...about, model, tools, search: true, compact });
    await start({ agents: { chat }, log }).run('chat', 'Go');
    const hosted: HostedTool = { kind: 'a.b', args: {}, providers: ['a'] };

    expect(model.requests[0]?.tools.map(({ name }) => name)).toStrictEqual(['toolbox', 'reread']);
    expect(() => agent({ ...about, model, tools: { reread: load }, compact })).toThrow('reread');
    expect(() => agent({ ...about, model, hosted: { reread: hosted }, compact })).toThrow('reread');

    const late = agent({ ...about, model, extra: () => ({ tools: { reread: load } }), compact });

    await expect(start({ agents: { late }, log }).run('late', 'Go')).rejects.toThrow('reread');
  });
});

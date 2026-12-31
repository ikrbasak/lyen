import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import { LimitError, createStore, mockModel, priced } from '#src/index';
import type { Agent, Compact, Model, ModelPart } from '#src/index';
import { crashed } from '#test/crash';
import { log } from '#test/log';
import { about, kit, load, notes, page, sent, slow, steps, story, summaries } from '#test/long';

const { agent, skill, start, tool } = kit;
const tools = { load: slow };
type Chat = Agent<Record<never, never>, never, string>;

function chatty(model: Model, compact: Compact): Chat {
  return agent({ ...about, model, tools, compact });
}

describe('summaries inside a run', () => {
  test('replace older messages before the limit, and what is saved stays whole', async () => {
    const model = mockModel(steps(12));
    const small = mockModel(notes(9));
    const chat = chatty(model, { tokens: 8000, model: small });
    const res = await start({ agents: { chat }, log }).run('chat', 'Go');

    expect(story(model)).toStrictEqual([
      '',
      'p0',
      'p0 p1',
      'p0 p1 p2',
      'p0 p1 p2 p3',
      'p0 p1 p2 p3 p4',
      'p0 p1 p2 p3 p4 p5',
      'Note 1. p4 p5 p6',
      'Note 1. p4 p5 p6 p7',
      'Note 1. p4 p5 p6 p7 p8',
      'Note 1. p4 p5 p6 p7 p8 p9',
      'Note 2. p8 p9 p10',
      'Note 2. p8 p9 p10 p11',
    ]);
    expect(res.messages).toHaveLength(25);
    expect(JSON.stringify(res.messages)).not.toMatch(/Note|Shortened/u);
    // 13 steps and 2 summaries.
    expect(res).toMatchObject({ steps: 13, usage: { input: 150, output: 75 } });
  });

  test('every message is summed up once, and a call stays with its result', async () => {
    const model = mockModel(steps(12));
    const small = mockModel(notes(9));
    const chat = chatty(model, { tokens: 8000, model: small });
    await start({ agents: { chat }, log }).run('chat', 'Go');
    const asked = small.requests.map((req) => JSON.stringify(req.messages[1]));

    expect(asked.map((text) => text.match(/p\d+:/gu))).toStrictEqual([
      ['p0:', 'p1:', 'p2:', 'p3:'],
      ['p4:', 'p5:', 'p6:', 'p7:'],
    ]);
    expect(asked[1]).toContain('Note 1.');
    expect(sent(model, 7).map(({ role }) => role)).toStrictEqual([
      'system',
      'user',
      'user',
      ...Array.from({ length: 3 }, () => ['assistant', 'tool']).flat(),
    ]);
  });

  test('the agent does not wait for a slow one, and its end stops it', async () => {
    const model = mockModel(steps(8));
    const stopped = vi.fn<() => void>();
    const never: Model = {
      id: 'never',
      async *stream({ signal }): AsyncGenerator<ModelPart> {
        signal.addEventListener('abort', stopped);
        await setTimeout(60_000, undefined, { signal });
        yield { type: 'text', text: '' };
      },
    };
    const chat = chatty(model, { tokens: 8000, model: never });
    const res = await start({ agents: { chat }, log }).run('chat', 'Go');

    expect(res.text).toBe('Done');
    expect(stopped).toHaveBeenCalledTimes(1);
    // Results are shortened at the limit instead.
    expect(story(model)[8]).toContain('- - -');
  });

  test('a summary is kept after a crash, and one that was not done is begun again', async () => {
    const store = createStore();
    const early = mockModel(steps(12).slice(0, 8));
    const first = chatty(early, { tokens: 8000, model: mockModel(notes(1)) });
    const failed = start({ agents: { chat: first }, store, log }).run('chat', 'Go', { id: 'one' });

    await expect(failed).rejects.toThrow('no turn 9');

    const rest = mockModel(steps(12).slice(8));
    const small = mockModel(['Note 2.']);
    const second = chatty(rest, { tokens: 8000, model: small });
    const app = start({ agents: { chat: second }, store: await crashed(store), log });
    const res = await app.continue('chat', 'one');

    expect(story(rest)).toStrictEqual([
      'Note 1. p4 p5 p6 p7',
      'Note 1. p4 p5 p6 p7 p8',
      'Note 1. p4 p5 p6 p7 p8 p9',
      'Note 2. p8 p9 p10',
      'Note 2. p8 p9 p10 p11',
    ]);
    expect(res.messages).toHaveLength(25);
  });

  test('a failed or cut off summary changes nothing, and is not tried at each step', async () => {
    const stream = vi.fn<() => void>();
    const broken: Model = {
      id: 'broken',
      async *stream(): AsyncGenerator<ModelPart> {
        stream();
        yield { type: 'text', text: 'Half' };
        yield { type: 'finish', reason: 'length', usage: { input: 1, output: 1, cached: 0 } };
      },
    };
    const model = mockModel(steps(9));
    const chat = chatty(model, { tokens: 8000, model: broken });
    const res = await start({ agents: { chat }, log }).run('chat', 'Go');

    expect(stream).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(model.requests)).not.toContain('Half');
    expect(res.usage).toMatchObject({ input: 101, output: 51 });
  });

  test('words of people and loaded skills stay, and results can be read again', async () => {
    const know = skill({ id: 'know', name: 'Know', description: 'Knows', instructions: 'Secret.' });
    const model = mockModel([
      [{ name: 'skill', input: { name: 'know' } }],
      ...steps(8).slice(0, -1),
      [{ name: 'reread', input: { call: '2-0' } }],
      'Done',
    ]);
    // Read once the first page is there.
    const nudge = vi.fn<(id: string) => Promise<void>>();
    const hint = tool({
      ...load,
      run: async ({ input, run }) => {
        await setTimeout(2);
        await nudge(run.id);
        return page(input);
      },
    });
    const small = mockModel(notes(3));
    const chat = agent({
      ...about,
      model,
      tools: { load: hint },
      skills: { know },
      compact: { tokens: 8000, model: small },
    });
    const app = start({ agents: { chat }, log });
    nudge.mockImplementationOnce(async (id) => app.nudge(id, 'Only this year.'));
    const res = await app.run('chat', 'Go');
    const last = JSON.stringify(sent(model, 9));

    expect(summaries(model, 9)).toStrictEqual(['Note 1.']);
    expect(last).toContain('Secret.');
    expect(last).toContain('"content":"Only this year."');
    expect(last).not.toContain('p0:');
    expect(res.messages.at(-2)).toMatchObject({ content: [{ data: { text: page('p0') } }] });
  });

  test('its cost counts for the limit', async () => {
    const price = { input: 100_000, output: 200_000 };
    const model = priced(mockModel(steps(12)), price);
    const compact = { tokens: 8000, model: priced(mockModel(notes(3)), price) };
    const chat = agent({ ...about, model, tools, compact, limit: { cost: 17 } });
    const error: unknown = await start({ agents: { chat }, log })
      .run('chat', 'Go')
      .catch((error_: unknown) => error_);

    // 8 steps and a summary cost 18.
    expect(error).toBeInstanceOf(LimitError);
    expect(error).toMatchObject({ kind: 'cost' });
  });
});

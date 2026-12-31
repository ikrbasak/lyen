import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createKit, createStore, mockModel } from '#src/index';
import type { Embedder, Extra, MockModel, Plan, Progress, Tool, Turn } from '#src/index';
import { crashed } from '#test/crash';
import { log } from '#test/log';
import { paused } from '#test/pause';

type Deps = { plan: string; mail: string };
type Work = Tool<Deps, never, z.ZodString, string>;

const { tool, agent, skill, start } = createKit<Deps>();

function make(id: string, description = 'Works'): Work {
  return tool({
    id,
    name: id,
    description,
    input: z.string(),
    needs: [],
    approve: ({ input }) => input === 'big',
    run: async ({ input }) => `${id} ${input}`,
  });
}

const clock = make('clock', 'Tells the time');
const refund = make('refund', 'Gives money back');
const crm = make('crm', 'Reads the sky');
const send = tool({
  id: 'send',
  name: 'Send',
  description: 'Sends a letter',
  input: z.string(),
  needs: ['mail'],
  run: async ({ deps }) => deps.mail,
});
const about = { id: 'chat', name: 'Chat', description: 'Chats', instructions: '' } as const;
const sets: Readonly<Record<string, Readonly<Record<string, Work>>>> = { pro: { crm }, free: {} };
const plans: readonly Plan[] = [{ tools: ['crm'] }];

function chosen(plan: string): Readonly<Record<string, Work>> {
  return sets[plan] ?? {};
}

const custom: Extra<Pick<Deps, 'plan'>> = async ({ deps }) => ({ tools: chosen(deps.plan) });

function planned({ steps }: Progress): Plan {
  return plans[steps] ?? {};
}

function use(name: string, input: unknown = 'a'): Turn {
  return [{ name, input }];
}

function names(model: MockModel): string[][] {
  return model.requests.map(({ tools }) => tools.map(({ name }) => name));
}

function last(model: MockModel): unknown {
  return model.requests.at(-1)?.messages.at(-1)?.content[0];
}

function point(text: string): readonly number[] {
  return /money|sky/u.test(text) ? [1, 0] : [0, 1];
}

describe('tools and skills for one run', () => {
  test('each run gets the tools of its customer', async () => {
    const model = mockModel([use('crm'), 'Done', use('crm'), 'Done']);
    const chat = agent({ ...about, model, tools: { clock }, needs: ['plan'], extra: custom });
    const app = start({ agents: { chat }, context: ['plan'], log });
    await app.run('chat', 'Hi', { context: { plan: 'pro' } });

    expect(last(model)).toMatchObject({ data: 'crm a', failed: false });

    await app.run('chat', 'Hi', { context: { plan: 'free' } });

    expect(names(model)).toStrictEqual([['clock', 'crm'], ['clock', 'crm'], ['clock'], ['clock']]);
    expect(last(model)).toMatchObject({
      data: 'The tool "crm" does not exist, or is no longer available',
      failed: true,
    });
  });

  test('extra skills join the others, and keep their tools closed until they are loaded', async () => {
    const own = { name: 'Skill', instructions: 'Be kind' };
    const letters = skill({ ...own, id: 'letters', description: 'Writes', tools: { send } });
    const refunds = skill({ ...own, id: 'refunds', description: 'Pays', tools: { refund } });
    const model = mockModel([use('send'), use('skill', { name: 'letters' }), use('send'), 'Done']);
    const chat = agent({
      ...about,
      model,
      needs: ['mail'],
      skills: { refunds },
      extra: () => ({ skills: { letters } }),
    });
    await start({ agents: { chat }, deps: { mail: 'Sent' }, log }).run('chat', 'Hi');

    expect(names(model)).toStrictEqual([
      ['skill'],
      ['skill'],
      ['send', 'skill'],
      ['send', 'skill'],
    ]);
    expect(model.requests[0]?.tools[0]?.description).toContain(
      '- refunds: Pays\n- letters: Writes',
    );
    expect(model.requests[1]?.messages.at(-1)).toMatchObject({
      content: [{ data: 'Load the skill "letters" before you use "send"', failed: true }],
    });
    expect(last(model)).toMatchObject({ data: 'Sent' });
  });

  test('a paused run makes its set again in another process', async () => {
    const store = createStore();
    const extra = vi.fn<Extra<Record<never, never>>>(() => ({ tools: { crm } }));
    const one = agent({ ...about, model: mockModel([use('crm', 'big')]), extra });
    const { id } = await paused(start({ agents: { chat: one }, store, log }).run('chat', 'Hi'));
    const copy = await crashed(store);
    const model = mockModel(['Done']);
    const two = agent({ ...about, model, extra });
    await start({ agents: { chat: two }, store, log }).resume('chat', id, true);

    expect(last(model)).toMatchObject({ data: 'crm big', failed: false });
    expect(extra).toHaveBeenCalledTimes(2);

    const gone = mockModel(['Sorry']);
    const three = agent({ ...about, model: gone, extra: () => ({}) });
    const app = start({ agents: { chat: three }, store: copy, log });

    await expect(app.resume('chat', id, true)).resolves.toMatchObject({ text: 'Sorry' });
    expect(last(gone)).toMatchObject({
      data: 'The tool "crm" does not exist, or is no longer available',
      failed: true,
    });
  });

  test('a step of extra is done once per run, also after a crash', async () => {
    const store = createStore();
    const pick = vi.fn<() => Promise<string>>(async () => 'pro').mockResolvedValueOnce('free');
    const extra: Extra<Record<never, never>> = async ({ step }) => ({
      tools: chosen(await step(pick)),
    });
    const stuck = tool({ ...clock, run: async () => setTimeout(10_000, '', { ref: false }) });
    const one = agent({
      ...about,
      tools: { clock: stuck },
      model: mockModel([use('clock')]),
      extra,
    });
    void start({ agents: { chat: one }, store, log }).run('chat', 'Hi', { id: 'one' });
    await setTimeout(40);
    const model = mockModel(['Done', 'Done']);
    const two = agent({ ...about, tools: { clock }, model, extra });
    const app = start({ agents: { chat: two }, store: await crashed(store), log });
    await app.continue('chat', 'one');

    expect(pick).toHaveBeenCalledTimes(1);
    expect(names(model)).toStrictEqual([['clock']]);

    await app.run('chat', 'Hi');

    expect(names(model)[1]).toStrictEqual(['clock', 'crm']);
  });

  test('a step is kept before the model is asked for the first time', async () => {
    const store = createStore();
    const pick = vi.fn<() => Promise<number>>(async () => 1);
    const extra: Extra<Record<never, never>> = async ({ step }) => {
      await step(pick);
      return {};
    };
    const chat = agent({ ...about, model: mockModel([]), extra });
    const app = start({ agents: { chat }, store, log });

    await expect(app.run('chat', 'Hi', { id: 'one' })).rejects.toThrow('no turn');
    await expect(app.continue('chat', 'one')).rejects.toThrow('no turn');
    expect(pick).toHaveBeenCalledTimes(1);
  });

  test('two things with one name or id are an error, and the same tool twice is not', async () => {
    const other = make('other');
    const twin = make('clock');
    const model = mockModel(['Done']);
    const own = { ...about, model, tools: { clock } };
    const name = agent({ ...own, extra: () => ({ tools: { clock: other } }) });
    const id = agent({ ...own, extra: () => ({ tools: { other: twin } }) });
    const same = agent({ ...own, extra: () => ({ tools: { clock } }) });

    await expect(start({ agents: { name }, log }).run('name', 'Hi')).rejects.toThrow(
      'Agent "chat" has two tools named "clock"',
    );
    await expect(start({ agents: { id }, log }).run('id', 'Hi')).rejects.toThrow(
      'Two different things have the id "clock"',
    );
    await expect(start({ agents: { same }, log }).run('same', 'Hi')).resolves.toMatchObject({
      text: 'Done',
    });
  });

  test('two skills with one name are an error', async () => {
    const own = { name: 'Skill', description: 'Helps', instructions: '' };
    const one = skill({ ...own, id: 'one' });
    const two = skill({ ...own, id: 'two' });
    const chat = agent({
      ...about,
      model: mockModel([]),
      skills: { one },
      extra: () => ({ skills: { one: two } }),
    });

    await expect(start({ agents: { chat }, log }).run('chat', 'Hi')).rejects.toThrow(
      'Agent "chat" has two skills named "one"',
    );
  });

  test('the search finds extra tools, and embeds each tool only once', async () => {
    const embed = vi.fn<Embedder['embed']>(async (texts) => texts.map((text) => point(text)));
    const look = use('toolbox', { query: 'money' });
    const model = mockModel([look, 'Done', look, 'Done', look, 'Done']);
    const chat = agent({
      ...about,
      model,
      tools: { clock, refund },
      search: { embedder: { id: 'fake', embed }, top: 2 },
      needs: ['plan'],
      extra: custom,
    });
    const app = start({ agents: { chat }, context: ['plan'], log });
    await app.run('chat', 'Hi', { context: { plan: 'pro' } });
    await app.run('chat', 'Hi', { context: { plan: 'pro' } });
    await app.run('chat', 'Hi', { context: { plan: 'free' } });

    expect(names(model)[1]).toStrictEqual(['refund', 'crm', 'toolbox']);
    expect(names(model)[3]).toStrictEqual(['refund', 'crm', 'toolbox']);
    expect(names(model)[5]).not.toContain('crm');
    expect(embed.mock.calls.map(([texts]) => texts.length)).toStrictEqual([3, 1, 1, 1]);
  });

  test('a plan can choose among them, and they can run in the background', async () => {
    const slow = tool({ ...crm, background: true });
    const model = mockModel([use('crm'), 'Wait', 'Done']);
    const chat = agent({
      ...about,
      model,
      tools: { clock },
      extra: () => ({ tools: { crm: slow } }),
      plan: planned,
    });
    await start({ agents: { chat }, log }).run('chat', 'Hi');

    expect(names(model).slice(0, 2)).toStrictEqual([['crm'], ['clock', 'crm']]);
    expect(JSON.stringify(model.requests.at(-1)?.messages)).toContain('crm a');
  });

  test('an agent inside another has its own set', async () => {
    const inner = mockModel([use('send'), 'Sent']);
    const helper = agent({
      ...about,
      id: 'helper',
      model: inner,
      needs: ['mail'],
      extra: () => ({ tools: { send } }),
    });
    const model = mockModel([use('helper', { prompt: 'Go' }), 'Done']);
    const chat = agent({ ...about, model, tools: { helper } });
    await start({ agents: { chat }, deps: { mail: 'Dear' }, log }).run('chat', 'Hi');

    expect(names(model)).toStrictEqual([['helper'], ['helper']]);
    expect(last(inner)).toMatchObject({ data: 'Dear' });
  });

  test('a run fails if its set cannot be made, and a paused one is not lost', async () => {
    const extra = vi.fn<Extra<Record<never, never>>>(() => ({ tools: { crm } }));
    const model = mockModel([use('crm', 'big'), 'Done']);
    const chat = agent({ ...about, model, extra });
    const app = start({ agents: { chat }, log });
    const { id } = await paused(app.run('chat', 'Hi'));
    extra.mockRejectedValueOnce(new Error('offline'));

    await expect(app.resume('chat', id, true)).rejects.toThrow('offline');
    await expect(paused(app.continue('chat', id))).resolves.toHaveProperty('id', id);
    await expect(app.resume('chat', id, true)).resolves.toMatchObject({ text: 'Done' });
  });
});

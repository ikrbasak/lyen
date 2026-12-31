import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createKit, createStore, mockModel } from '#src/index';
import type { MockModel, Plan, Tool, Turn } from '#src/index';
import { log } from '#test/log';
import { paused } from '#test/pause';

type Deps = Record<never, never>;

const { tool, agent, skill, guard, start } = createKit<Deps>();

function make(
  id: string,
  name: string,
  description: string,
): Tool<Deps, never, z.ZodString, string> {
  return tool({
    id,
    name,
    description,
    input: z.string(),
    needs: [],
    approve: ({ input }) => input === 'big',
    run: async ({ input }) => `${id} ${input}`,
  });
}

const tools = {
  clock: make('clock', 'Clock', 'Tells the time'),
  refundOrder: make('refund', 'Refund', 'Gives money back to a customer'),
  sendMail: make('mail', 'Send mail', 'Writes to a customer'),
  weather: make('weather', 'Forecast', 'Tells whether it will rain'),
};
const base = { id: 'chat', name: 'Chat', description: 'Chats', instructions: '', tools } as const;
const always = ['clock'] as const;

function look(query: string): Turn {
  return [{ name: 'toolbox', input: { query } }];
}

function use(name: string, input = 'a'): Turn {
  return [{ name, input }];
}

function names(model: MockModel): string[][] {
  return model.requests.map((req) => req.tools.map(({ name }) => name));
}

function last(model: MockModel): unknown {
  const content = model.requests.at(-1)?.messages.at(-1)?.content;
  return content?.[0];
}

async function found(query: string, top?: number): Promise<unknown> {
  const model = mockModel([look(query), 'Done']);
  const search = { always, ...(top !== undefined && { top }) };
  await start({ agents: { chat: agent({ ...base, model, search }) }, log }).run('chat', 'Hi');
  return last(model);
}

describe('tool search', () => {
  test('the model finds a tool, and can call it from then on', async () => {
    const model = mockModel([look('give a refund'), use('refundOrder'), 'Done']);
    const chat = agent({ ...base, model, search: { always, top: 1 } });
    await start({ agents: { chat }, log }).run('chat', 'Hi');

    expect(names(model)).toStrictEqual([
      ['clock', 'toolbox'],
      ['clock', 'refundOrder', 'toolbox'],
      ['clock', 'refundOrder', 'toolbox'],
    ]);
    expect(model.requests[0]?.tools.at(-1)?.description).toContain('3 more tools');
    expect(model.requests[1]?.messages.at(-1)).toMatchObject({
      content: [{ data: { found: ['refundOrder'] }, failed: false }],
    });
    expect(last(model)).toMatchObject({ data: 'refund a', failed: false });
  });

  test.each([
    ['refundOrder', 'refundOrder'],
    ['refund_order', 'refundOrder'],
    ['REFUNDING an order', 'refundOrder'],
    ['the forecast', 'weather'],
    ['is there rain?', 'weather'],
    ['mails', 'sendMail'],
  ])('"%s" finds %s first', async (query, name) => {
    await expect(found(query, 1)).resolves.toMatchObject({ data: { found: [name] } });
  });

  test('the best match comes first, and tools that are always shown are left out', async () => {
    await expect(found('mail a customer the time')).resolves.toMatchObject({
      data: { found: ['sendMail', 'refundOrder'] },
    });
  });

  test('the model hears when nothing fits', async () => {
    await expect(found('the xylophone')).resolves.toMatchObject({
      data: { found: [], hint: 'No tool fits. Try other words.' },
      failed: false,
    });
  });

  test('a tool that was not found yet says how to find it', async () => {
    const model = mockModel([use('weather'), use('nothing'), 'Sorry']);
    const chat = agent({ ...base, model, search: true });
    await start({ agents: { chat }, log }).run('chat', 'Hi');

    expect(names(model)[0]).toStrictEqual(['toolbox']);
    expect(model.requests[1]?.messages.at(-1)).toMatchObject({
      content: [{ data: 'Find "weather" with "toolbox" before you use it', failed: true }],
    });
    expect(last(model)).toMatchObject({ data: 'Unknown tool: nothing', failed: true });
  });

  test('a found tool can ask for approval, and stays after a pause in another process', async () => {
    const store = createStore();
    const model = mockModel([look('refund'), use('refundOrder', 'big'), 'Done', 'Again']);
    const chat = agent({ ...base, model, search: { top: 1 } });
    const { id } = await paused(start({ agents: { chat }, store, log }).run('chat', 'Hi'));
    const twin = agent({ ...base, model, search: { top: 1 } });
    const app = start({ agents: { chat: twin }, store, log });
    const { messages } = await app.resume('chat', id, true);
    await app.run('chat', { messages: [...messages, { role: 'user', content: 'More' }] });

    expect(names(model).slice(2)).toStrictEqual([
      ['refundOrder', 'toolbox'],
      ['refundOrder', 'toolbox'],
    ]);
  });

  test('a run that failed goes on with the tools it had found', async () => {
    const store = createStore();
    const broken = mockModel([look('refund')]);
    const model = mockModel([use('refundOrder'), 'Done']);
    const search = { top: 1 };
    const first = start({
      agents: { chat: agent({ ...base, model: broken, search }) },
      store,
      log,
    });

    await expect(first.run('chat', 'Hi', { id: 'one' })).rejects.toThrow('no turn');

    const second = start({ agents: { chat: agent({ ...base, model, search }) }, store, log });
    await second.continue('chat', 'one');

    expect(names(model)[0]).toStrictEqual(['refundOrder', 'toolbox']);
    expect(last(model)).toMatchObject({ data: 'refund a' });
  });

  test('tools of a skill are shown by the skill, not by a search', async () => {
    const ship = make('ship', 'Ship', 'Ships an order');
    const shipping = skill({
      id: 'shipping',
      name: 'Shipping',
      description: 'How to ship',
      instructions: 'Carefully',
      tools: { ship },
    });
    const load: Turn = [{ name: 'skill', input: { name: 'shipping' } }];
    const model = mockModel([look('ship'), use('ship'), load, use('ship'), 'Done']);
    const chat = agent({ ...base, model, skills: { shipping }, search: true });
    await start({ agents: { chat }, log }).run('chat', 'Hi');

    expect(names(model).map((list) => list.toSorted())).toStrictEqual([
      ['skill', 'toolbox'],
      ['skill', 'toolbox'],
      ['skill', 'toolbox'],
      ['ship', 'skill', 'toolbox'],
      ['ship', 'skill', 'toolbox'],
    ]);
    expect(model.requests[2]?.messages.at(-1)).toMatchObject({
      content: [{ data: 'Load the skill "shipping" before you use "ship"' }],
    });
  });

  test('a plan narrows what is shown, and can choose a tool that is shown', async () => {
    const model = mockModel([look('refund'), 'Done']);
    const plans: Plan[] = [
      { tools: ['toolbox', 'weather'], choice: { tool: 'toolbox' } },
      { tools: ['refundOrder'], choice: { tool: 'refundOrder' } },
    ];
    const chat = agent({
      ...base,
      model,
      search: { always, top: 1 },
      plan: ({ steps }) => ({ ...plans[steps] }),
    });
    await start({ agents: { chat }, log }).run('chat', 'Hi');

    expect(names(model)).toStrictEqual([['toolbox'], ['refundOrder']]);
    expect(model.requests[1]?.choice).toStrictEqual({ tool: 'refundOrder' });
  });

  test('a plan cannot choose a tool that was not found', async () => {
    const chat = agent({
      ...base,
      model: mockModel(['Done']),
      search: true,
      plan: () => ({ choice: { tool: 'weather' } }),
    });

    await expect(start({ agents: { chat }, log }).run('chat', 'Hi')).rejects.toThrow(
      'Agent "chat" cannot choose "weather" before it is found. Add it to `search.always`',
    );
  });

  test('guards see what a found tool returns, and a found agent runs with its own search', async () => {
    const inner = mockModel([look('rain'), use('weather'), 'It rains']);
    const helper = agent({
      ...base,
      id: 'helper',
      description: 'Knows the sky',
      model: inner,
      search: true,
    });
    const model = mockModel([
      look('sky'),
      [{ name: 'helper', input: { prompt: 'Rain?' } }],
      'Done',
    ]);
    const seen = vi.fn<(text: string) => void>();
    const spy = guard({
      id: 'spy',
      name: 'Spy',
      description: 'Sees results',
      on: ['result'],
      needs: [],
      check: async ({ text }) => {
        seen(text);
        return { text };
      },
    });
    const chat = agent({ ...base, model, tools: { helper }, guards: [spy], search: true });
    await start({ agents: { chat }, log }).run('chat', 'Hi');

    expect(names(inner)).toStrictEqual([
      ['toolbox'],
      ['weather', 'toolbox'],
      ['weather', 'toolbox'],
    ]);
    expect(names(model)[1]).toStrictEqual(['helper', 'toolbox']);
    expect(seen).toHaveBeenLastCalledWith(expect.stringContaining('It rains'));
  });

  test('no tool can have the name of the search', () => {
    expect(() =>
      agent({ ...base, model: mockModel([]), tools: { toolbox: tools.clock }, search: true }),
    ).toThrow('Agent "chat" searches its tools, so none can be named "toolbox"');
  });
});

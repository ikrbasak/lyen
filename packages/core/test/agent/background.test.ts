import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import { LimitError, mockModel } from '#src/index';
import {
  about,
  call,
  common,
  echo,
  forever,
  kit,
  last,
  news,
  quick,
  slow,
  tools,
} from '#test/aside';
import type { Deps } from '#test/aside';
import { log } from '#test/log';
import { paused } from '#test/pause';

const { tool, agent, workflow, guard, start } = kit;

async function later(input: string): Promise<string> {
  return setTimeout(Number(input), input);
}

async function secret(input: string): Promise<string> {
  return setTimeout(5, input);
}

describe('background tools', () => {
  test('the agent goes on at once, and gets the result when it is there', async () => {
    const over = Promise.withResolvers<string>();
    const model = mockModel([
      [call('slow', 'a')],
      (): { name: string; input: string }[] => {
        over.resolve('ready');
        return [call('quick', 'b')];
      },
      'Done',
    ]);
    const hook = vi.fn<Deps['hook']>(echo).mockImplementationOnce(async () => over.promise);
    const app = start({ agents: { chat: agent({ ...about, model, tools }) }, deps: { hook }, log });
    const stream = app.stream('chat', 'Go');
    const events = await Array.fromAsync(stream, ({ type, path }) => `${type} ${path.at(-1)}`);
    const res = await stream.result;

    expect(last(model, 1)).toMatchObject({
      role: 'tool',
      content: [{ id: '1-0', failed: false }],
    });
    expect(JSON.stringify(last(model, 1))).toContain('Started in the background as call 1-0');
    expect(last(model, 2)).toMatchObject({ role: 'user', from: 'task' });
    expect(news(model, 2)).toStrictEqual([
      { call: '1-0', tool: 'slow', failed: false, result: 'ready' },
    ]);
    expect(res.messages.map(({ role }) => role)).toStrictEqual([
      'assistant',
      'tool',
      'assistant',
      'tool',
      'user',
      'assistant',
    ]);
    expect(events.filter((event) => event === 'end slow')).toHaveLength(1);
  });

  test('an agent with nothing left to do waits, so no result is lost', async () => {
    const model = mockModel([[call('slow', '5'), call('slow', '40')], 'Wait', 'One', 'Both']);
    const app = start({
      agents: { chat: agent({ ...about, model, tools }) },
      deps: { hook: later },
      log,
    });

    await expect(app.run('chat', 'Go')).resolves.toMatchObject({ text: 'Both', steps: 4 });
    expect(news(model, 2)).toMatchObject([{ call: '1-0', result: '5' }]);
    expect(news(model, 3)).toMatchObject([{ call: '1-1', result: '40' }]);
  });

  test('the model sees errors, also after retries and a timeout', async () => {
    const hook = vi.fn<Deps['hook']>().mockRejectedValue(new Error('down'));
    const twice = tool({ ...slow, id: 'twice', retry: { max: 1 } });
    const short = tool({
      ...common,
      id: 'short',
      name: 'Short',
      needs: [],
      timeout: 5,
      run: async ({ sleep }) => sleep(1000),
    });
    const model = mockModel([
      [
        { name: 'twice', input: 'a' },
        { name: 'short', input: 'a' },
        { name: 'short', input: 1 },
      ],
      ...Array.from({ length: 4 }, () => 'Ok'),
    ]);
    const own = agent({ ...about, model, tools: { twice, short } });
    const { messages } = await start({ agents: { own }, deps: { hook }, log }).run('own', 'Go');
    const said = JSON.stringify(messages);

    expect(hook).toHaveBeenCalledTimes(2);
    expect(said).toContain(String.raw`\"tool\":\"twice\",\"failed\":true,\"result\":\"down\"`);
    expect(said).toMatch(/short[^}]*failed[^}]*true[^}]*timeout/u);
    expect(said).toMatch(/short[^}]*failed[^}]*true[^}]*Invalid input/u);
  });

  test('a limit or an error ends the calls before the run ends', async () => {
    const ended = vi.fn<() => void>();
    const hook: Deps['hook'] = async (input, signal) => {
      try {
        return await forever(input, signal);
      } finally {
        await setTimeout(5);
        ended();
      }
    };
    const limited = agent({
      ...about,
      id: 'limited',
      tools,
      limit: { steps: 1 },
      model: mockModel([[call('slow', 'a')]]),
    });
    const broken = agent({
      ...about,
      id: 'broken',
      tools,
      model: mockModel([[call('slow', 'a')]]),
    });
    const app = start({ agents: { limited, broken }, deps: { hook }, log });

    await expect(app.run('limited', 'Go')).rejects.toThrow(LimitError);
    expect(ended).toHaveBeenCalledTimes(1);
    await expect(app.run('broken', 'Go')).rejects.toThrow('no turn 2');
    expect(ended).toHaveBeenCalledTimes(2);
  });

  test('agents and workflows can run in the background, and stream', async () => {
    const helper = agent({
      ...about,
      id: 'helper',
      background: true,
      model: mockModel([[call('slow', 'deep')], 'Helped', 'Helped']),
      tools: { slow },
    });
    const flow = workflow({ ...common, id: 'flow', name: 'Flow' }).step(quick);
    const model = mockModel([
      [
        { name: 'helper', input: { prompt: 'Help' } },
        { name: 'flow', input: 'flowed' },
      ],
      ...Array.from({ length: 3 }, () => 'Ok'),
    ]);
    const boss = agent({ ...about, id: 'boss', model, tools: { helper, flow } });
    const app = start({ agents: { boss }, deps: { hook: echo }, log });
    const stream = app.stream('boss', 'Go');
    const paths = await Array.fromAsync(stream, ({ type, path }) => `${type} ${path.join('.')}`);
    const { messages } = await stream.result;

    expect(paths).toContain('end boss.helper.slow');
    expect(paths).toContain('text boss.helper');
    expect(JSON.stringify(messages)).toContain(String.raw`\"result\":\"Helped\"`);
    expect(JSON.stringify(messages)).toContain(String.raw`\"result\":\"flowed\"`);
  });

  test('a nudge is read while the agent waits', async () => {
    const over = Promise.withResolvers<string>();
    const model = mockModel([
      [call('slow', 'a')],
      'Wait',
      (): string => {
        over.resolve('ok');
        return 'Read';
      },
      'Done',
    ]);
    const app = start({
      agents: { chat: agent({ ...about, model, tools }) },
      deps: { hook: async () => over.promise },
      log,
    });
    const run = app.run('chat', 'Go', { id: 'one' });
    await vi.waitFor(() => {
      expect(model.requests).toHaveLength(2);
    });
    await setTimeout(5);
    await app.nudge('one', 'Still there?');

    await expect(run).resolves.toMatchObject({ text: 'Done' });
    expect(last(model, 2)?.content).toBe('Still there?');
  });

  test('guards check a late result, and a goal is judged only at the end', async () => {
    const hide = guard({
      id: 'hide',
      name: 'Hide',
      description: 'Hides',
      on: ['result'],
      needs: [],
      check: ({ text }) => ({ text: text.replace('secret', '***') }),
    });
    const judge = vi.fn<(text: string) => void>();
    const model = mockModel([[call('slow', 'secret')], 'Wait', 'Done']);
    const own = agent({
      ...about,
      model,
      tools,
      guards: [hide],
      goal: {
        text: 'Finish',
        judge: ({ text }) => {
          judge(text);
          return { reached: true };
        },
      },
    });
    await start({ agents: { own }, deps: { hook: secret }, log }).run('own', 'Go');

    expect(news(model, 2)).toMatchObject([{ result: '***' }]);
    expect(judge.mock.calls).toStrictEqual([['Done']]);
  });

  test('a tool that was found by a search runs in the background, also after a pause', async () => {
    const hook = vi.fn<Deps['hook']>(echo);
    const pay = tool({ ...slow, id: 'pay', name: 'Pay', approve: true });
    const model = mockModel([
      [{ name: 'pay', input: 'early' }],
      [{ name: 'toolbox', input: { query: 'pay' } }],
      [{ name: 'pay', input: 'a' }],
      'Wait',
      'Done',
    ]);
    const own = agent({ ...about, model, tools: { pay }, search: true });
    const app = start({ agents: { own }, deps: { hook }, log });
    const { id } = await paused(app.run('own', 'Go'));

    expect(last(model, 1)).toMatchObject({
      content: [{ failed: true, data: 'Find "pay" with "toolbox" before you use it' }],
    });
    expect(model.requests[2]?.tools.map(({ name }) => name)).toContain('pay');
    await expect(app.resume('own', id, true)).resolves.toMatchObject({ text: 'Done' });
    expect(news(model, 4)).toMatchObject([{ tool: 'pay', failed: false, result: 'a' }]);
    expect(hook).toHaveBeenCalledTimes(1);
  });
});

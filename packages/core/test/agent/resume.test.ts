import { setTimeout } from 'node:timers/promises';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { z } from 'zod';
import { StoppedError, createStore, mockModel } from '#src/index';
import type { Agent, Store } from '#src/index';
import {
  about,
  call,
  common,
  echo,
  forever,
  gated,
  kit,
  last,
  news,
  slow,
  stepper,
  tools,
} from '#test/aside';
import type { Deps } from '#test/aside';
import { crashed } from '#test/crash';
import { log } from '#test/log';
import { paused } from '#test/pause';

const { tool, agent, start } = kit;

// Starts a run that never ends, and returns what a crash would leave of it.
async function cut(chat: Agent<Deps, 'hook', string>, hook: Deps['hook']): Promise<Store> {
  const store = createStore();
  void start({ agents: { chat }, deps: { hook }, store, log }).run('chat', 'Go', { id: 'one' });
  await setTimeout(60);
  return crashed(store);
}

describe('background tools that pause or are cut off', () => {
  test('after a crash, what finished is kept and only the rest runs again', async () => {
    const steps = vi.fn<(key: string) => Promise<string>>(echo);
    const work = stepper('work', steps);
    const calls = ['a', 'b', 'c'].map((input) => ({ name: 'work', input }));
    const hook = vi.fn<Deps['hook']>(forever).mockImplementationOnce(async () => '!');
    // The model is still busy when the first call has finished.
    const model = gated(mockModel([calls]), Promise.withResolvers().promise);
    const first = agent({ ...about, tools: { work }, model });
    const copy = await cut(first, hook);
    hook.mockClear();
    hook.mockImplementation(async () => '?');
    const more = mockModel(['One', 'Two', 'Three', 'Four']);
    const second = agent({ ...about, tools: { work }, model: more });
    const app = start({ agents: { chat: second }, deps: { hook }, store: copy, log });
    const res = await app.continue('chat', 'one');
    const said = JSON.stringify(res.messages);

    expect(hook.mock.calls.map(([input]) => input)).toStrictEqual(['b', 'c']);
    expect(steps).toHaveBeenCalledTimes(9);
    expect(said.match(/[abc][!?]/gu)).toStrictEqual(['a!', 'b?', 'c?']);
    await expect(copy.list('')).resolves.toStrictEqual([]);
  });

  test('pauses only when nothing else can go on, and each answer reaches its call', async () => {
    const hook = vi.fn<Deps['hook']>(async (input) => setTimeout(10, input));
    const model = mockModel([
      [call('sure', 'a'), call('slow', 'x'), call('sure', 'b')],
      [call('quick', 'y')],
      ...Array.from({ length: 4 }, () => 'Ok'),
    ]);
    const app = start({ agents: { chat: agent({ ...about, model, tools }) }, deps: { hook }, log });
    const first = await paused(app.run('chat', 'Go'));

    expect(first.question).toBe('a');
    expect(hook).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(model.requests.at(-1)?.messages)).toContain(String.raw`\"result\":\"x\"`);

    const second = await paused(app.resume('chat', first.id, 'yes'));

    expect(second.question).toBe('b');
    expect(news(model, model.requests.length - 1)).toMatchObject([{ result: 'a: yes' }]);
    await expect(app.resume('chat', first.id, 'no')).resolves.toMatchObject({ text: 'Ok' });
    expect(news(model, model.requests.length - 1)).toMatchObject([{ result: 'b: no' }]);
    expect(hook).toHaveBeenCalledTimes(2);
  });

  test('a call that the agent waits for can pause while others run', async () => {
    const hook = vi.fn<Deps['hook']>(async (input) => setTimeout(10, input));
    const model = mockModel([
      [call('slow', 'x'), call('now', 'a'), call('sure', 'b')],
      ...Array.from({ length: 3 }, () => 'Ok'),
    ]);
    const app = start({ agents: { chat: agent({ ...about, model, tools }) }, deps: { hook }, log });
    const { id, question } = await paused(app.run('chat', 'Go'));

    expect(question).toBe('a');
    expect(model.requests).toHaveLength(1);

    const next = await paused(app.resume('chat', id, 'yes'));

    expect(next.question).toBe('b');
    expect(model.requests[1]?.messages.at(-2)).toMatchObject({
      role: 'tool',
      content: [{ name: 'slow' }, { data: 'a: yes' }, { name: 'sure' }],
    });
    expect(news(model, 1)).toMatchObject([{ result: 'x' }]);
    await expect(app.resume('chat', id, 'no')).resolves.toMatchObject({ text: 'Ok' });
    expect(hook).toHaveBeenCalledTimes(1);
  });

  test('approval is asked in the background, and declining is told', async () => {
    const hook = vi.fn<Deps['hook']>(echo);
    const pay = tool({ ...slow, id: 'pay', name: 'Pay', approve: true });
    const model = mockModel([[{ name: 'pay', input: 'a' }], 'Wait', 'Ok']);
    const own = agent({ ...about, model, tools: { pay } });
    const app = start({ agents: { own }, deps: { hook }, log });
    const { id, question } = await paused(app.run('own', 'Go'));

    expect(question).toMatchObject({ type: 'approval', tool: 'pay', input: 'a' });
    await expect(app.resume('own', id, false)).resolves.toMatchObject({ text: 'Ok' });
    expect(news(model, 2)).toMatchObject([{ failed: true, result: 'Tool "pay" was declined' }]);
    expect(hook).not.toHaveBeenCalled();
  });

  test('an answer is not lost in a crash before it was used', async () => {
    const store = createStore();
    const disk = { copy: store };
    const busy = tool({
      ...common,
      id: 'busy',
      name: 'Busy',
      needs: ['hook'],
      run: async ({ input, ask, deps, signal }) => {
        const said = await ask(input, z.string());
        return deps.hook(said, signal);
      },
    });
    const calls = ['a', 'b'].map((input) => ({ name: 'busy', input }));
    const model = mockModel([calls, 'Ok', 'Ok', 'Ok']);
    const own = agent({ ...about, model, tools: { busy } });
    const hook = vi.fn<Deps['hook']>(async () => {
      await vi.waitFor(() => {
        expect(last(model, 2)?.content).toBe('Hurry');
      });
      // The agent has read the message and saved, while the answer is still in use.
      await setTimeout(5);
      disk.copy = await crashed(store);
      return '';
    });
    const app = start({ agents: { own }, deps: { hook }, store, log });
    await paused(app.run('own', 'Go', { id: 'one' }));
    await app.nudge('one', 'Hurry');
    await paused(app.resume('own', 'one', 'yes'));
    const other = agent({ ...about, model: mockModel(['Ok', 'Ok']), tools: { busy } });
    const seen = vi.fn<Deps['hook']>(echo);
    const later = start({ agents: { own: other }, deps: { hook: seen }, store: disk.copy, log });
    const { question } = await paused(later.continue('own', 'one'));

    expect(question).toBe('b');
    expect(seen.mock.calls.map(([said]) => said)).toStrictEqual(['yes']);
  });

  test('a sleep in a worker holds no process', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const hour = 3_600_000;
    const nap = tool({
      ...common,
      id: 'nap',
      name: 'Nap',
      needs: [],
      run: async ({ sleep }) => {
        await sleep(hour);
        return 'rested';
      },
    });
    const model = mockModel([[{ name: 'nap', input: '' }], 'Wait', 'Ok']);
    const own = agent({ ...about, model, tools: { nap } });
    const app = start({ agents: { own }, log });
    const worker = app.work({ poll: 5 });
    const id = await app.queue('own', 'Go');
    await vi.waitFor(async () => {
      await expect(app.runs()).resolves.toMatchObject([{ status: 'paused' }]);
    });
    // It sleeps until now, however slow the machine is.
    vi.setSystemTime(Date.now() + hour);

    await expect(app.result('own', id)).resolves.toMatchObject({ text: 'Ok' });
    expect(news(model, 2)).toMatchObject([{ result: 'rested' }]);

    await worker.stop();
  });

  test('stopping ends the calls, and going on starts them again', async () => {
    const hook = vi.fn<Deps['hook']>(forever);
    const model = mockModel([[call('slow', 'a')], 'Wait', 'Ok', 'Ok']);
    const app = start({ agents: { chat: agent({ ...about, model, tools }) }, deps: { hook }, log });
    const run = app.run('chat', 'Go', { id: 'one' });
    const ended = Promise.allSettled([run]);
    await vi.waitFor(() => {
      expect(model.requests).toHaveLength(2);
    });
    await app.stop('one');
    await ended;

    await expect(run).rejects.toThrow(StoppedError);
    expect(hook.mock.calls[0]?.[1]).toHaveProperty('aborted', true);

    hook.mockImplementation(echo);

    await expect(app.continue('chat', 'one')).resolves.toMatchObject({ text: 'Ok' });
    expect(hook).toHaveBeenCalledTimes(2);
  });

  test('calls and the agent save at the same time without losing anything', async () => {
    const once = vi.fn<(key: string) => Promise<string>>(async (key) => setTimeout(1, key));
    const work = stepper('work', once);
    const front = { ...stepper('front', once), background: false };
    const names = ['work', 'front', 'work', 'front'];
    const calls = names.map((name, at) => ({ name, input: `${name}${at}-` }));
    const first = agent({ ...about, tools: { work, front }, model: mockModel([calls]) });
    const copy = await cut(first, forever);
    const model = mockModel(['Ok', 'Ok', 'Ok']);
    const second = agent({ ...about, tools: { work, front }, model });
    const app = start({ agents: { chat: second }, deps: { hook: echo }, store: copy, log });

    await expect(app.continue('chat', 'one')).resolves.toMatchObject({ text: 'Ok' });
    expect(once).toHaveBeenCalledTimes(12);
  });
});

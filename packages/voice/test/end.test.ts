import { createStore, mockModel } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import { realtime } from '#src/index';
import { crashed } from '#test/crash';
import { clock } from '#test/parts';
import { boot, dial } from '#test/phone';
import { forever } from '#test/setup';

describe('a call that ends', () => {
  test('without a connection keeps what was heard, and the next call goes on', async () => {
    const time = clock();
    const store = createStore();
    const phone = await dial({
      store,
      hears: ['Pay'],
      answers: [
        { call: 'pay', input: { amount: 1 } },
        { say: 'It is paid now.', hold: 3 },
      ],
    });
    phone.say();

    await expect.poll(phone.heard).toBe('It is ');

    time.at += 250;
    phone.server.drop();

    await expect(phone.over).rejects.toThrow('The connection to the realtime model is lost');

    const next = await dial({ store, hears: ['Go on'], answers: [{ say: 'Where were we?' }] });
    next.say();

    await expect.poll(next.heard).toBe('Where were we?');
    expect(next.known()).toStrictEqual([
      'user: Pay',
      expect.stringMatching(/^function_call: call/u),
      'function_call_output: paid',
      'assistant: It is ',
      'user: ',
      'assistant: Where were we?',
    ]);
    expect(next.server.refused()).toStrictEqual([]);
  });

  test('in a crash leaves a run that goes on in another call, or without a voice', async () => {
    const store = createStore();
    const phone = await dial({
      store,
      pay: async (_amount, signal) => forever(signal),
      hears: ['Pay'],
      answers: [{ call: 'pay', input: { amount: 1 } }],
    });
    phone.say();

    await expect.poll(phone.known).toHaveLength(2);

    const [{ id: run } = { id: '' }] = await phone.app.runs();
    const left = await crashed(store);
    const again = await crashed(left);
    const next = await dial({ store: left, answers: [{ say: 'It is paid.' }] });
    await next.call.run(
      async ({ voice, signal }) => next.app.continue('chat', run, { signal, context: { voice } }),
      { run },
    );

    await expect.poll(next.heard).toBe('It is paid.');
    expect(next.server.refused()).toStrictEqual([]);

    const { app } = boot({ store: again });
    const voice = mockModel(['Paid, in writing.']);

    await expect(app.continue('chat', run, { context: { voice } })).resolves.toMatchObject({
      text: 'Paid, in writing.',
    });
  });

  test('with close stops the run, and the loop ends', async () => {
    const phone = await dial({ hears: ['Hi'], answers: [{ say: 'One two three.', hold: 1 }] });
    phone.say();

    await expect.poll(phone.known).toHaveLength(2);

    await phone.call.close();

    await expect(phone.over).resolves.toBeUndefined();
    await expect(phone.memory.read('t')).resolves.toMatchObject([{ content: 'Hi' }]);
  });

  test('before it began, when nobody answers', async () => {
    const { server } = await dial();
    await server.close();
    const live = realtime({ key: 'x', model: 'm', url: server.url.replace('http', 'ws') });
    const opts = { signal: new AbortController().signal, on: vi.fn<() => void>() };

    await expect(live.open(opts)).rejects.toThrow('The connection to the realtime model is lost');
    await expect(live.open({ ...opts, signal: AbortSignal.abort() })).rejects.toThrow(/abort/u);
  });
});

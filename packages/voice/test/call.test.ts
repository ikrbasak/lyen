import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import { kinds, paused } from '#test/parts';
import { dial } from '#test/phone';

const ada = { role: 'user' } as const;

describe('a call', () => {
  test('answers what the person says, and remembers it', async () => {
    const phone = await dial({
      hears: ['Hi there ', 'Bye'],
      answers: [{ say: 'Hello my friend.' }, { say: 'See you.' }],
    });
    phone.say();

    await expect.poll(phone.heard).toBe('Hello my friend.');
    await expect.poll(async () => phone.memory.read('t')).toHaveLength(2);
    expect(kinds(phone)).toStrictEqual(['said', 'sound', 'sound', 'sound']);

    // The sound takes 300 ms, and a person waits for that.
    await setTimeout(320);
    phone.say();

    await expect.poll(phone.heard).toBe('Hello my friend.See you.');
    await expect
      .poll(async () => phone.memory.read('t'))
      .toMatchObject([
        { ...ada, content: 'Hi there' },
        { content: [{ text: 'Hello my friend.' }] },
        { ...ada, content: 'Bye' },
        { content: [{ text: 'See you.' }] },
      ]);

    // The model still has what it heard itself, not only the words.
    expect(phone.known()).toStrictEqual([
      'user: ',
      'assistant: Hello my friend.',
      'user: ',
      'assistant: See you.',
    ]);
    expect(phone.server.refused()).toStrictEqual([]);
  });

  test('uses tools, with what they need and their own checks', async () => {
    const pay = vi.fn<(amount: number) => Promise<string>>().mockResolvedValue('paid 1');
    const phone = await dial({
      pay,
      hears: ['Pay one'],
      answers: [
        { say: 'One moment.', call: 'pay', input: { amount: 'x' } },
        { call: 'pay', input: { amount: 1 } },
        { say: 'Done.' },
      ],
    });
    phone.say();

    await expect.poll(phone.heard).toBe('One moment.Done.');
    expect(pay.mock.calls.map(([amount]) => amount)).toStrictEqual([1]);
    expect(phone.known()).toStrictEqual([
      'user: ',
      'assistant: One moment.',
      expect.stringMatching(/^function_call: call/u),
      expect.stringMatching(/^function_call_output: Error: .*number/u),
      expect.stringMatching(/^function_call: call/u),
      'function_call_output: paid 1',
      'assistant: Done.',
    ]);
    expect(phone.server.refused()).toStrictEqual([]);
  });

  test('a tool waits for approval, and the run goes on in the call', async () => {
    const phone = await dial({
      hears: ['Pay twenty'],
      answers: [
        { say: 'Is that okay?', call: 'pay', input: { amount: 20 } },
        { say: 'It is paid.' },
      ],
    });
    phone.say();

    await expect.poll(() => phone.parts.at(-1)).toMatchObject({ type: 'paused' });

    const run = paused(phone);
    await phone.call.run(
      async ({ voice, signal }) =>
        phone.app.resume('chat', run, true, { signal, context: { voice } }),
      { run },
    );

    await expect.poll(phone.heard).toMatch(/It is paid\.$/u);
    await expect
      .poll(async () => phone.memory.read('t'))
      .toMatchObject([
        ada,
        { content: [{ text: 'Is that okay?' }, { name: 'pay' }] },
        { content: [{ data: 'paid' }] },
        { content: [{ text: 'It is paid.' }] },
      ]);
  });

  test('can begin with the agent', async () => {
    const phone = await dial({ answers: [{ say: 'Welcome!' }] });
    await phone.call.run(({ voice, signal }) =>
      phone.app.stream(
        'chat',
        { prompt: 'Greet the caller', thread: 't' },
        { signal, context: { voice } },
      ),
    );

    await expect.poll(phone.heard).toBe('Welcome!');
    expect(phone.known()).toStrictEqual(['user: Greet the caller', 'assistant: Welcome!']);
  });

  test('goes on after a run that failed or reached its limit', async () => {
    const phone = await dial({
      steps: 1,
      hears: ['One', 'Two', 'Three'],
      answers: [
        { say: 'Well', fail: 'Too busy' },
        { call: 'pay', input: { amount: 1 } },
        { say: 'Hi.' },
      ],
    });
    phone.say();

    await expect
      .poll(() => phone.parts.at(-1))
      .toMatchObject({
        type: 'failed',
        error: { message: 'Too busy (server_error)' },
      });

    phone.say();

    await expect.poll(() => kinds(phone).filter((type) => type === 'failed')).toHaveLength(2);

    phone.say();

    await expect.poll(phone.heard).toMatch(/Hi\.$/u);
    expect(phone.known()).toStrictEqual(['user: ', 'assistant: Hi.']);
  });
});

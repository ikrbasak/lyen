import { describe, expect, test, vi } from 'vitest';
import { asked, clock, guard, kinds } from '#test/parts';
import { dial } from '#test/phone';
import { forever } from '#test/setup';

describe('a person who interrupts', () => {
  test('stops the sound, and the agent remembers only what was heard', async () => {
    const time = clock();
    const phone = await dial({
      hears: ['Tell me', 'Wait'],
      answers: [{ say: 'One two three four.' }, { say: 'Yes?' }],
    });
    phone.say();

    await expect.poll(phone.heard).toBe('One two three four.');
    await expect.poll(async () => phone.memory.read('t')).toHaveLength(2);

    time.at += 200;
    phone.talk();

    await expect.poll(() => phone.parts.at(-1)).toStrictEqual({ type: 'interrupted' });

    phone.rest();

    await expect.poll(phone.heard).toMatch(/Yes\?$/u);

    await expect
      .poll(async () => phone.memory.read('t'))
      .toMatchObject([
        { content: 'Tell me' },
        { content: [{ text: 'One two ' }] },
        { content: 'Wait' },
        { content: [{ text: 'Yes?' }] },
      ]);
    expect(phone.known()).toStrictEqual([
      'user: ',
      'assistant: One two ',
      'user: ',
      'assistant: Yes?',
    ]);
    expect(phone.server.refused()).toStrictEqual([]);
  });

  test('stops a model that still speaks', async () => {
    const time = clock();
    const phone = await dial({
      hears: ['Tell me', 'Wait'],
      answers: [{ say: 'One two three four.', hold: 3 }, { say: 'Yes?' }],
    });
    phone.say();

    // The last word waits, because its text may still be taken back.
    await expect.poll(phone.heard).toBe('One two ');

    time.at += 100;
    phone.say();

    await expect.poll(phone.heard).toBe('One two Yes?');

    await expect
      .poll(async () => phone.memory.read('t'))
      .toMatchObject([
        { content: 'Tell me' },
        { content: [{ text: 'One ' }] },
        { content: 'Wait' },
        { content: [{ text: 'Yes?' }] },
      ]);
    expect(phone.server.sessions[0]?.sent).toContainEqual(
      expect.objectContaining({ type: 'response.cancel' }),
    );
    expect(phone.server.refused()).toStrictEqual([]);
  });

  test('a cough does not stop a tool, and the answer waits for it', async () => {
    const open = Promise.withResolvers<string>();
    const phone = await dial({
      pay: async () => open.promise,
      hears: ['Pay', undefined],
      answers: [{ call: 'pay', input: { amount: 1 } }, { say: 'It is paid.' }],
    });
    phone.say();

    await expect.poll(phone.known).toHaveLength(2);

    phone.talk();
    await phone.server.sessions[0]?.until('input_audio_buffer.append', 3);
    open.resolve('paid');

    await expect.poll(phone.known).toContain('assistant: It is paid.');
    expect(phone.heard()).toBe('');

    phone.rest();

    await expect.poll(phone.heard).toBe('It is paid.');
  });

  test('words stop a tool', async () => {
    const stopped = vi.fn<() => void>();
    const phone = await dial({
      pay: async (_amount, signal) => {
        signal.addEventListener('abort', stopped);
        return forever(signal);
      },
      hears: ['Pay', 'No, stop'],
      answers: [{ call: 'pay', input: { amount: 1 } }, { say: 'Okay.' }],
    });
    phone.say();

    await expect.poll(phone.known).toHaveLength(2);

    phone.say();

    await expect.poll(phone.heard).toBe('Okay.');
    expect(stopped).toHaveBeenCalledTimes(1);
    await expect
      .poll(async () => phone.memory.read('t'))
      .toMatchObject([
        { content: 'Pay' },
        { content: [{ name: 'pay' }] },
        { content: [{ failed: true }] },
        { content: 'No, stop' },
        { content: [{ text: 'Okay.' }] },
      ]);
    expect(phone.server.refused()).toStrictEqual([]);
  });

  test('a pause in a sentence loses nothing', async () => {
    const begun = vi.fn<() => void>();
    const waits = [forever];
    // The first words are still being checked when the next ones come.
    const slow = guard({
      on: ['input'],
      check: async ({ signal }): Promise<undefined> => {
        begun();
        await waits.shift()?.(signal);
      },
    });
    const phone = await dial({
      guards: [slow],
      hears: ['Book a table', 'for two'],
      answers: [{ say: 'Done.' }],
    });
    phone.say();

    await expect.poll(() => begun.mock.calls).toHaveLength(1);

    phone.say();

    await expect.poll(phone.heard).toBe('Done.');
    expect(kinds(phone)).toStrictEqual(['said', 'said', 'sound']);
    await expect
      .poll(async () => phone.memory.read('t'))
      .toMatchObject([{ content: 'Book a table for two' }, { content: [{ text: 'Done.' }] }]);
    expect(phone.known()).toStrictEqual(['user: Book a table for two', 'assistant: Done.']);
  });

  test('a second thing at once is part of the same conversation', async () => {
    const phone = await dial({
      hears: ['Book a table', 'for two', 'at eight'],
      answers: [{ say: 'Done.' }, { say: 'Done.' }, { say: 'Done.' }],
    });
    phone.say();
    phone.say();
    phone.say();

    await expect.poll(phone.heard).toMatch(/Done\.$/u);

    await expect.poll(async () => asked(phone)).toBe('Book a table for two at eight');
    expect(phone.server.refused()).toStrictEqual([]);
  });
});

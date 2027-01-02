import { mockModel } from '@lyen/core';
import { describe, expect, test } from 'vitest';
import { clock, guard, paused, sounds } from '#test/parts';
import { forever, script } from '#test/setup';
import { ear, ring, soon, tone, voice } from '#test/voiced';

describe('a call with any text model', () => {
  test('answers what was said, in the conversation', async () => {
    const time = clock();
    const model = mockModel(['Hello there, Ada. How can I help you?', 'Fine, thank you.']);
    const line = await ring({ model, listener: ear('Hi', 'How are you?'), speaker: voice() });
    line.say();

    await expect.poll(line.heard).toBe('Hello there, Ada. How can I help you?');
    expect(line.parts[0]).toStrictEqual({ type: 'said', text: 'Hi' });

    expect(new Set(sounds(line).map(({ media }) => media))).toStrictEqual(
      new Set(['audio/pcm;rate=24000']),
    );
    expect(sounds(line).filter(({ data }) => data.length % 2 === 1)).toStrictEqual([]);
    await expect.poll(async () => line.memory.read('t')).toHaveLength(2);

    // All of it has been played.
    time.at += 10_000;
    line.say();

    await expect.poll(line.heard).toMatch(/Fine, thank you\.$/u);
    expect(model.requests[1]?.messages).toMatchObject([
      { role: 'system' },
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: [{ text: 'Hello there, Ada. How can I help you?' }] },
      { role: 'user', content: 'How are you?' },
    ]);
  });

  test('the first sentence is heard while the model still writes', async () => {
    const line = await ring({
      model: script([
        'This is the first. And then ',
        async (signal): Promise<never> => forever(signal),
      ]),
      listener: ear('Hi'),
      speaker: voice(),
    });
    line.say();

    await expect.poll(line.heard).toBe('This is the first. ');
  });

  test('uses tools, and speaks before and after them', async () => {
    const speaker = voice();
    const line = await ring({
      model: script(['One moment please.', { amount: 5 }], ['It is all paid now.']),
      listener: ear('Pay 5'),
      speaker,
    });
    line.say();

    await expect.poll(line.heard).toBe('One moment please.It is all paid now.');
    expect(speaker.asked).toStrictEqual(['One moment please.', 'It is all paid now.']);
  });

  test('a tool that needs approval pauses the run', async () => {
    const line = await ring({
      model: script([{ amount: 50 }], ['It is all paid now.']),
      listener: ear('Pay 50'),
      speaker: voice(),
    });
    line.say();

    await expect.poll(line.kinds).toStrictEqual(['said', 'paused']);

    const run = paused(line);
    await line.call.run(
      async ({ voice: model, signal }) =>
        line.app.resume('chat', run, true, { signal, context: { voice: model } }),
      { run },
    );

    await expect.poll(line.heard).toBe('It is all paid now.');
  });

  test('who is interrupted remembers only what was heard', async () => {
    const time = clock();
    const line = await ring({
      model: mockModel(['This was heard. This was not heard.', 'Yes?']),
      listener: ear('Tell me', 'Wait'),
      speaker: voice(),
    });
    line.say();

    await expect.poll(line.heard).toBe('This was heard. This was not heard.');
    await expect.poll(async () => line.memory.read('t')).toHaveLength(2);

    // The first sentence takes 160 ms, and two more words of the next one have been said.
    time.at += 265;
    line.say();

    await expect.poll(line.heard).toMatch(/Yes\?$/u);
    expect(line.kinds()).toContain('interrupted');
    await expect
      .poll(async () => line.memory.read('t'))
      .toMatchObject([
        { content: 'Tell me' },
        { content: [{ text: 'This was heard. This was ' }] },
        { content: 'Wait' },
        { content: [{ text: 'Yes?' }] },
      ]);
  });

  test('stops the model and the speaker when the person interrupts', async () => {
    const stopped: string[] = [];
    async function wait(_text: string, signal: AbortSignal): Promise<void> {
      signal.addEventListener('abort', () => {
        stopped.push('speaker');
      });
      await soon();
    }
    const line = await ring({
      model: script(
        [
          'This is the first. This is the second. And',
          async (signal): Promise<never> => {
            signal.addEventListener('abort', () => {
              stopped.push('model');
            });
            return forever(signal);
          },
        ],
        ['Good.'],
      ),
      listener: ear('Hi', 'Stop'),
      speaker: voice(wait),
    });
    line.say();

    await expect.poll(line.heard).toContain('This is the first. ');

    line.say();

    await expect.poll(line.heard).toMatch(/Good\.$/u);
    expect(stopped).toContain('model');
  });

  test('no word is heard that a guard has not let through', async () => {
    const secret = guard({
      on: ['output'],
      check: ({ text }) => ({ text: text.replace('1234', '****') }),
    });
    const line = await ring(
      {
        model: mockModel(['Your code is ready. It is 1234.', 'It is ready for you.']),
        listener: ear('Code?', 'And?'),
        speaker: voice(),
      },
      [secret],
    );
    line.say();

    await expect.poll(async () => line.memory.read('t')).toHaveLength(2);

    line.say();

    await expect.poll(line.heard).toBe('It is ready for you.');
  });

  test('a sentence that ends in the middle of a sample does not spoil the next one', async () => {
    const line = await ring({
      model: mockModel(['This is the first. This is the second.']),
      listener: ear('Hi'),
      speaker: {
        id: 'odd',
        async *speak() {
          yield { data: Buffer.from([1, 2, 3]), media: 'audio/pcm' };
        },
      },
    });
    line.say();

    await expect.poll(line.heard).toBe('This is the first. This is the second.');
    expect(sounds(line).map(({ data }) => data.join(' '))).toStrictEqual(['1 2', '1 2']);
  });

  test('two messages in one answer are both heard', async () => {
    const line = await ring({
      model: {
        id: 'two',
        async *stream() {
          yield { type: 'text', text: 'I look it up now.', block: 'a' };
          yield { type: 'text', text: 'Here is what I found.', block: 'b' };
          yield { type: 'finish', reason: 'stop', usage: { input: 1, output: 1, cached: 0 } };
        },
      },
      listener: ear('Hi'),
      speaker: voice(),
    });
    line.say();

    await expect.poll(line.heard).toBe('I look it up now.Here is what I found.');
  });

  test('a speaker that fails, or gives a file, is a failed run and not the end', async () => {
    const line = await ring({
      model: mockModel(Array.from({ length: 9 }, () => 'Hello there, Ada.')),
      listener: ear('Hi', 'Hi'),
      speaker: {
        id: 'mp3',
        async *speak() {
          yield { data: tone(10), media: 'audio/mpeg' };
        },
      },
    });
    line.say();

    await expect.poll(line.kinds).toStrictEqual(['said', 'failed']);
    expect(line.parts.at(-1)).toMatchObject({ error: { message: /raw sound/u } });
  });

  test('a listener that fails ends the call, so that nobody talks to nothing', async () => {
    const line = await ring({
      model: mockModel([]),
      listener: ear(new Error('Wrong key')),
      speaker: voice(),
    });
    line.say();

    await expect(line.over).rejects.toThrow('Wrong key');
  });
});

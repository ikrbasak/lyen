import { setImmediate } from 'node:timers/promises';
import { CutError, SuspendedError } from '@lyen/core';
import type { Guard } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import { speak } from '#src/index';
import type { Piece, Speech } from '#src/index';
import { boot, forever, mouth, script, stuck } from '#test/setup';
import type { Place } from '#test/setup';

const talk = { prompt: 'Hi', thread: 't' };
const asked = { role: 'user', content: 'Hi' };

type Play = (piece: Piece, count: number) => unknown;

// Plays the sound, and returns what was heard.
async function play(speech: Speech<unknown>, each: Play = () => ''): Promise<string> {
  let heard = '';
  let count = 0;
  for await (const piece of speech) {
    heard += Buffer.from(piece.data).toString();
    count += 1;
    await each(piece, count);
  }
  return heard;
}

// Does something after so many pieces.
function after(count: number, run: () => unknown): Play {
  return (_piece, at) => (at === count ? run() : undefined);
}

// The id of a run that waits for a person.
async function paused(result: Promise<unknown>): Promise<string> {
  const [end] = await Promise.allSettled([result]);
  if (end.status === 'rejected' && end.reason instanceof SuspendedError) {
    return end.reason.id;
  }
  throw new Error('It did not pause');
}

function start({ app, memory }: Place, speaker = mouth()): Speech<{ readonly text: string }> {
  return speak((signal) => app.stream('chat', talk, { signal }), {
    speaker,
    thread: { memory, id: 't' },
  });
}

async function* words(...all: readonly string[]): AsyncGenerator<string> {
  yield* all;
}

async function busy(): Promise<never> {
  throw new Error('Too busy');
}

const secret: Guard<object, never> = {
  id: 'secret',
  name: 'Secret',
  description: 'Hides numbers',
  on: ['output'],
  needs: [],
  live: { size: 1 },
  check: ({ text }) => ({ text: text.replaceAll(/\d/gu, '#') }),
};

describe('an answer that is read out', () => {
  test('is cut into sentences, and nothing of it is lost', async () => {
    const speaker = mouth();
    const text = 'It costs 3.50 euros today. Yes. Really! 🎉 What else can I do for you';
    const speech = start(boot(script([text])), speaker);

    await expect(play(speech)).resolves.toBe(text);
    expect(speaker.asked).toStrictEqual([
      'It costs 3.50 euros today. ',
      'Yes. Really! ',
      '🎉 What else can I do for you',
    ]);
    await expect(speech.result).resolves.toMatchObject({ text });
  });

  test('is heard while it is still being written', async () => {
    const speech = start(boot(script(['It is sunny today. And it ', forever])));
    const stop = after(2, async () => speech.stop());

    await expect(play(speech, stop)).resolves.toBe('It is sunny today. ');
  });

  test('stays in order, and is made ahead, but not too far', async () => {
    const text = 'This is the first. This is the second. This is three. This is four. And five.';
    const open = Promise.withResolvers<boolean>();
    const speaker = mouth(async () => open.promise);
    const heard = play(start(boot(script([text])), speaker));

    await expect.poll(() => speaker.asked).toHaveLength(3);

    await setImmediate();

    expect(speaker.asked).toHaveLength(3);

    open.resolve(true);

    await expect(heard).resolves.toBe(text);
    expect(speaker.asked).toHaveLength(5);
  });

  test('what it says before a tool runs is not held back', async () => {
    const open = Promise.withResolvers<string>();
    const speaker = mouth();
    const place = boot(script(['One moment', { amount: 1 }], ['Done']), {
      pay: async () => open.promise,
    });
    const heard = play(start(place, speaker));

    await expect.poll(() => speaker.asked).toStrictEqual(['One moment']);

    open.resolve('paid');

    await expect(heard).resolves.toBe('One momentDone');
  });

  test('a stop ends the sound, the model and the tools, and keeps what was heard', async () => {
    const stopped = vi.fn<(reason: unknown) => void>();
    async function wait(signal: AbortSignal): Promise<never> {
      signal.addEventListener('abort', () => {
        stopped(signal.reason);
      });
      return forever(signal);
    }
    const place = boot(script(['It is sunny today. And it is warm. And windy too. ', wait]));
    const speaker = stuck('And');
    const speech = start(place, speaker);
    const stop = after(2, async () => {
      await expect.poll(() => speaker.asked).toContain('And it is warm. ');

      await setImmediate();
      await speech.stop();
    });

    await expect(play(speech, stop)).resolves.toBe('It is sunny today. ');
    expect(stopped).toHaveBeenCalledWith(new CutError('It is sunny today. '));
    expect(speaker.stopped).toContain('And it is warm. ');
    await expect(speech.result).rejects.toBeInstanceOf(CutError);
    await expect(place.memory.read('t')).resolves.toMatchObject([
      asked,
      { content: [{ text: 'It is sunny today. ' }] },
    ]);
  });

  test('a stop after the model is done shortens what was saved', async () => {
    const place = boot(script(['It is sunny today. And it is warm.']));
    const speech = start(place);
    await play(speech);
    // The player had it all, but played only one piece.
    await speech.stop(1);

    await expect(place.memory.read('t')).resolves.toMatchObject([
      asked,
      { content: [{ text: 'It is sunny today. ' }] },
    ]);
  });

  test('a stop after everything was heard changes nothing', async () => {
    const place = boot(script(['It is sunny. 🎉']));
    const speech = start(place);
    await play(speech);
    await speech.stop();

    await expect(place.memory.read('t')).resolves.toMatchObject([
      asked,
      { content: [{ text: 'It is sunny. 🎉' }] },
    ]);
  });

  test('leaving the loop is a stop', async () => {
    const place = boot(script(['It is sunny today. And it ', forever]));
    for await (const { text } of start(place)) {
      expect(text).toBe('It is sunny today. ');

      break;
    }

    await expect(place.memory.read('t')).resolves.toHaveLength(2);
  });

  test('the signal is a stop too', async () => {
    const place = boot(script([forever]));
    const stop = new AbortController();
    const speech = speak((signal) => place.app.stream('chat', talk, { signal }), {
      speaker: mouth(),
      thread: { memory: place.memory, id: 't' },
      signal: stop.signal,
    });
    const heard = play(speech);
    await setImmediate();
    stop.abort();

    await expect(heard).resolves.toBe('');

    await speech.stop();

    await expect(place.memory.read('t')).resolves.toStrictEqual([asked]);
  });

  test('only what the guards let through is said', async () => {
    const place = boot(script(['Your code is 1234, as you know.']), { guards: [secret] });

    await expect(play(start(place))).resolves.toBe('Your code is ####, as you know.');
  });

  test('a speaker that fails stops the run', async () => {
    const place = boot(script(['It is sunny today. And ', forever]));
    const speaker = mouth((): never => {
      throw new Error('No voice');
    });
    const speech = start(place, speaker);

    await expect(play(speech)).rejects.toThrow('No voice');
    await expect(speech.result).rejects.toBeInstanceOf(CutError);
    await expect(place.memory.read('t')).resolves.toStrictEqual([asked]);
  });

  test('a run that fails is told by its result, after what it said', async () => {
    const speech = start(boot(script(['It is sunny today.', busy])));

    await expect(play(speech)).resolves.toBe('It is sunny today.');
    await expect(speech.result).rejects.toThrow('Too busy');
  });

  test('a run waits for approval, and goes on with a voice', async () => {
    const place = boot(script(['I need your okay.', { amount: 20 }], ['All is paid. Bye now.']));
    const speech = start(place);

    await expect(play(speech)).resolves.toBe('I need your okay.');

    const run = await paused(speech.result);
    const next = speak(async (signal) => place.app.resume('chat', run, true, { signal }), {
      speaker: mouth(),
      thread: { memory: place.memory, id: 't', run },
    });
    await play(
      next,
      after(2, async () => next.stop()),
    );

    await expect(place.memory.read('t')).resolves.toMatchObject([
      asked,
      { content: [{ text: 'I need your okay.' }, { name: 'pay' }] },
      { role: 'tool', content: [{ data: 'paid' }] },
      { content: [{ text: 'All is paid. ' }] },
    ]);
  });

  test('the answer to a message can be said, and goes on without the sound', async () => {
    const open = Promise.withResolvers<boolean>();
    async function wait(): Promise<boolean> {
      return open.promise;
    }
    const { app, memory } = boot(script(['It is sunny today. And ', wait, 'warm.']));
    const worker = app.work({ poll: 5 });
    const { run = '' } = await app.say('chat', { prompt: 'Hi', thread: 't' });
    const speech = speak((signal) => app.follow('chat', run, { signal }), { speaker: mouth() });
    const stop = after(2, async () => speech.stop());

    await expect(play(speech, stop)).resolves.toBe('It is sunny today. ');

    open.resolve(true);

    await expect(app.result('chat', run)).resolves.toMatchObject({
      text: 'It is sunny today. And warm.',
    });

    await worker.stop();
    await memory.threads.cut('t', { run, text: 'It is sunny today. ' });

    await expect(memory.read('t')).resolves.toMatchObject([
      { role: 'user' },
      { content: [{ text: 'It is sunny today. ' }] },
    ]);
  });

  test('any other text can be said too', async () => {
    const speech = speak(() => words('Please hold', ' the line.'), { speaker: mouth() });

    await expect(play(speech)).resolves.toBe('Please hold the line.');
    await expect(speech.result).resolves.toBeUndefined();
  });

  test('a text without an end or a space is still said in parts', async () => {
    const speaker = mouth();
    const text = `${'word '.repeat(150)}${'x'.repeat(700)}`;

    await expect(play(speak(() => words(text), { speaker }))).resolves.toBe(text);
    expect(speaker.asked.map(({ length }) => length)).toStrictEqual([600, 150, 600, 100]);
  });
});

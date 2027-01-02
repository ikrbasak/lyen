import { mockModel } from '@lyen/core';
import { describe, expect, test } from 'vitest';
import { voiced } from '#src/index';
import type { LiveEvent, LiveSession } from '#src/index';
import { ear, soon, tone, voice } from '#test/voiced';

type Heard = { readonly session: LiveSession; readonly events: readonly LiveEvent[] };

async function hear(opts: Partial<Parameters<typeof voiced>[0]>): Promise<Heard> {
  const events: LiveEvent[] = [];
  const session = await voiced({
    model: mockModel([]),
    listener: ear('One', 'Two', 'Three'),
    speaker: voice(),
    ...opts,
  }).open({
    signal: new AbortController().signal,
    on: (event) => {
      events.push(event);
    },
  });
  return { session, events };
}

function told(events: readonly LiveEvent[]): readonly string[] {
  return events.map((event) => (event.type === 'said' ? event.text : event.type));
}

const one = [{ type: 'speech' }, { type: 'said', text: 'One' }];

describe('hearing when somebody talks', () => {
  test('tells when they begin, and what they said once they are silent', async () => {
    const listener = ear('One');
    const { session, events } = await hear({ listener });
    session.send(tone(1000, 0));
    session.send(tone(300));

    await expect.poll(() => events).toStrictEqual([{ type: 'speech' }]);

    session.send(tone(700, 0));

    await expect.poll(() => events).toStrictEqual(one);
    // With a moment before it, so that the first sound of a word is not cut off.
    expect(listener.sizes[0]).toBeGreaterThan(1000);
    expect(listener.sizes[0]).toBeLessThan(1400);
  });

  test('takes sound in pieces of any size', async () => {
    const { session, events } = await hear({});
    const all = Buffer.concat([tone(300), tone(700, 0)]);
    for (let at = 0; at < all.length; at += 333) {
      session.send(all.subarray(at, at + 333));
    }

    await expect.poll(() => events).toStrictEqual(one);
  });

  test('a pause inside of a sentence does not end it, and `pause` says how long one is', async () => {
    const { session, events } = await hear({});
    session.send(Buffer.concat([tone(300), tone(400, 0), tone(300), tone(700, 0)]));

    await expect.poll(() => events).toStrictEqual(one);

    const short = await hear({ pause: 200 });
    short.session.send(Buffer.concat([tone(300), tone(400, 0), tone(300), tone(700, 0)]));

    await expect.poll(() => told(short.events)).toStrictEqual(['speech', 'One', 'speech', 'Two']);
  });

  test.each([
    ['a click', Buffer.concat([tone(40), tone(900, 0)])],
    ['a quiet room', tone(2000, 0.002)],
    ['a fan that has run for a while', Buffer.concat([tone(3000, 0.006), tone(2000, 0.012)])],
  ])('%s is nobody', async (_name, sound) => {
    const { session, events } = await hear({});
    session.send(sound);
    await soon();

    expect(events).toStrictEqual([]);
  });

  test('a noise that stays becomes part of the silence', async () => {
    const { session, events } = await hear({});
    session.send(tone(40_000, 0.04));

    await expect.poll(() => events.length).toBeGreaterThan(1);

    const before = events.length;
    session.send(tone(10_000, 0.04));
    await soon();

    expect(events).toHaveLength(before);
  });

  test('a speech without an end is written down in parts', async () => {
    const { session, events } = await hear({ detect: () => true });
    session.send(tone(65_000));

    await expect.poll(() => events).toStrictEqual([...one, { type: 'speech' }]);
  });

  test('another detector can decide, and gets 32 milliseconds at a time', async () => {
    const sizes = new Set<number>();
    const { session, events } = await hear({
      rate: 16_000,
      detect: async (frame) => {
        sizes.add(frame.length);
        return frame.some((sample) => sample !== 0);
      },
    });
    session.send(Buffer.concat([tone(300, 0.001), tone(900, 0)]));

    await expect.poll(() => events).toStrictEqual(one);
    expect(sizes).toStrictEqual(new Set([512]));
  });

  test('a detector that fails ends it', async () => {
    const error = new Error('No model file');
    const { session, events } = await hear({
      detect: async () => {
        throw error;
      },
    });
    session.send(tone(100));

    await expect.poll(() => events).toStrictEqual([{ type: 'closed', error }]);
  });

  test('tells what was said in order, also if the first one takes longer', async () => {
    const first = Promise.withResolvers<string>();
    const texts = [first.promise, Promise.resolve('Two')].values();
    const { session, events } = await hear({
      listener: { id: 'slow', listen: async () => String(await texts.next().value) },
    });
    session.send(Buffer.concat([tone(300), tone(700, 0), tone(300), tone(700, 0)]));
    await soon();

    expect(events).toStrictEqual([{ type: 'speech' }, { type: 'speech' }]);

    first.resolve('One');

    await expect
      .poll(() => events.slice(2))
      .toStrictEqual([
        { type: 'said', text: 'One' },
        { type: 'said', text: 'Two' },
      ]);
  });

  test('says nothing once it is closed', async () => {
    const { session, events } = await hear({});
    session.send(tone(300));
    await soon();
    session.close();
    session.send(tone(700, 0));
    await soon();

    expect(events).toStrictEqual([{ type: 'speech' }]);
  });
});

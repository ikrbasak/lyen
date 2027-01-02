import { apis } from '@lyen/providers';
import { describe, expect, test } from 'vitest';
import { ring } from '#test/ring';

describe('live calls with the packages of real providers', () => {
  test.each(apis)('hears, uses a tool and speaks: %s', async (api) => {
    const { parts, texts, sounds } = await ring(
      api,
      [
        { say: [{ call: 'orders', input: { id: 'A1' } }] },
        { say: [{ text: 'Your order is on its way. It comes tomorrow.' }] },
      ],
      'Where is order A1?',
    );

    await expect.poll(() => parts).toHaveLength(3);
    expect(parts).toMatchObject([
      { type: 'said', text: 'Where is order A1?' },
      { type: 'sound', text: 'Your order is on its way. ', media: 'audio/pcm;rate=24000' },
      { type: 'sound', text: 'It comes tomorrow.' },
    ]);
    expect(JSON.stringify(texts.requests.at(-1)?.body)).toContain('A1 was sent');
    expect(texts.refused).toStrictEqual([]);
    expect(sounds.refused()).toStrictEqual([]);
    // What the person says is sent on while they talk, and only the answer is sent as a whole.
    expect(sounds.sessions).toHaveLength(1);
    expect(sounds.requests.map(({ path }) => path)).toStrictEqual([
      '/v1/audio/speech',
      '/v1/audio/speech',
    ]);
  });
});

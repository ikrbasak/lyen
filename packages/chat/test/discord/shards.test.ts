import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { discord } from '#src/index';
import type { DiscordOptions } from '#src/index';
import { bot, discordmock } from '#test/discord/mock';
import type { DiscordMock } from '#test/discord/mock';
import type { Told } from '#test/host';
import { log } from '#test/log';

const wait = { timeout: 18_000 };

type Line = {
  readonly mock: DiscordMock;
  readonly end: () => Promise<void>;
  readonly done: Promise<void>;
};

async function connect(
  size: Partial<DiscordMock['size']>,
  shards?: DiscordOptions['shards'],
  next: readonly Told[] = [],
): Promise<Line> {
  const mock = await discordmock();
  Object.assign(mock.size, size);
  mock.next.push(...next.map((told) => (): Told => told));
  const ends = new AbortController();
  const platform = discord({ ...bot, url: mock.url, ...(shards && { shards }) });
  const line = { push: async (): Promise<void> => undefined, signal: ends.signal, log };
  const done = platform.connect?.(line) ?? Promise.resolve();
  return {
    mock,
    done,
    end: async (): Promise<void> => {
      ends.abort();
      await done;
    },
  };
}

const sent = z.object({ shard: z.tuple([z.number(), z.number()]) });

function shardsof({ frames }: DiscordMock): readonly number[][] {
  return frames.filter(({ op }) => op === 2).map(({ data }) => sent.parse(data).shard);
}

// The connections that were begun, once there are as many.
async function begun(mock: DiscordMock, count: number): Promise<readonly number[][]> {
  return vi.waitFor(() => {
    const shards = shardsof(mock);

    expect(shards).toHaveLength(count);

    return shards.toSorted(([one = 0, all = 0], [two = 0, more = 0]) => all - more || one - two);
  }, wait);
}

describe('a large bot on Discord', () => {
  test('has as many connections as Discord says', async () => {
    const { mock, end } = await connect({ shards: 3, width: 16 });

    await expect(begun(mock, 3)).resolves.toStrictEqual([
      [0, 3],
      [1, 3],
      [2, 3],
    ]);

    expect(mock.lines.size).toBe(3);

    await end();
  });

  test('has only the connections that are for this process', async () => {
    const { mock, end } = await connect({ shards: 1, width: 16 }, { count: 4, own: [1, 3] });

    await expect(begun(mock, 2)).resolves.toStrictEqual([
      [1, 4],
      [3, 4],
    ]);

    await end();
  });

  test('begins one after the other, if it may not begin all at once', async () => {
    const { mock, end } = await connect({ shards: 2, width: 1 });

    await expect(begun(mock, 1)).resolves.toStrictEqual([[0, 2]]);

    const start = Date.now();

    await expect(begun(mock, 2)).resolves.toStrictEqual([
      [0, 2],
      [1, 2],
    ]);

    expect(Date.now() - start).toBeGreaterThan(5000);

    await end();
  });

  test('asks again when it has got too large', async () => {
    const { mock, end } = await connect({ shards: 1, least: 2, grown: 2, width: 16 });

    await expect(begun(mock, 3)).resolves.toStrictEqual([
      [0, 1],
      [0, 2],
      [1, 2],
    ]);

    await end();
  });

  test('gives up if Discord wants more, but says the same number', async () => {
    const { mock, done } = await connect({ shards: 1, least: 2, width: 16 });

    await expect(done).rejects.toMatchObject({ code: 'gateway 4011' });
    expect(shardsof(mock)).toStrictEqual([[0, 1]]);
  });

  test('gives up if the number that someone chose is too small', async () => {
    const { mock, done } = await connect({ shards: 2, least: 2, width: 16 }, { count: 1 });

    await expect(done).rejects.toMatchObject({ code: 'gateway 4011' });
    expect(shardsof(mock)).toStrictEqual([[0, 1]]);
  });

  test('begins no session when few are left, because the token would be lost', async () => {
    const { mock, end } = await connect({ remaining: 3, reset: 60_000, width: 16 });
    await vi.waitFor(() => {
      expect(mock.calls).toHaveLength(2);
    }, wait);

    expect(mock.frames).toStrictEqual([]);

    await end();
  });

  test('asks again where to connect when Discord is down', async () => {
    const { mock, end } = await connect({}, undefined, [{ status: 503 }]);
    const shards = await begun(mock, 1);

    expect(shards).toStrictEqual([[0, 1]]);

    await end();
  });

  test.for([{ count: 0 }, { count: 1.5 }, { count: 2, own: [2] }, { count: 2, own: [-1] }])(
    'refuses %j',
    (shards) => {
      expect(() => discord({ ...bot, shards })).toThrow('Discord needs a `count`');
    },
  );
});

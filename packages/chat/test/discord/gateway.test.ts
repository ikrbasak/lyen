import { describe, expect, test, vi } from 'vitest';
import { discord } from '#src/index';
import type { Received } from '#src/index';
import { bot, discordmock, said } from '#test/discord/mock';
import type { DiscordMock } from '#test/discord/mock';
import { log } from '#test/log';

const wait = { timeout: 18_000 };

type Line = {
  readonly mock: DiscordMock;
  readonly got: string[];
  readonly stop: () => void;
  readonly done: Promise<void>;
  /** Whether saving fails. */
  readonly now: { broken: boolean };
};

async function connect(every?: number): Promise<Line> {
  const mock = await discordmock();
  mock.pulse.every = every ?? mock.pulse.every;
  const got: string[] = [];
  const now = { broken: false };
  const ends = new AbortController();
  const push = async (list: Received['list']): Promise<void> => {
    if (now.broken) {
      now.broken = false;
      throw new Error('The disk is full');
    }
    got.push(...list.map(({ id }) => id));
  };
  const { connect: open } = discord({ ...bot, url: mock.url });
  const done = open?.({ push, signal: ends.signal, log }) ?? Promise.resolve();
  await vi.waitFor(() => {
    expect(mock.lines.size).toBe(1);
  }, wait);
  return {
    mock,
    got,
    now,
    done,
    stop: (): void => {
      ends.abort();
    },
  };
}

function drop({ lines }: DiscordMock, code: number): void {
  for (const line of lines) {
    // At once, because the client can be back before anyone has seen that it was gone.
    lines.delete(line);
    line.close(code);
  }
}

describe('the connection to Discord', () => {
  test('goes on where it broke, without a gap', async () => {
    const { mock, got, stop, done } = await connect();
    mock.tell('MESSAGE_CREATE', said({ id: '1' }));
    await vi.waitFor(() => {
      expect(got).toStrictEqual(['1']);
    }, wait);
    drop(mock, 1001);
    mock.tell('MESSAGE_CREATE', said({ id: '2' }));
    await vi.waitFor(() => {
      expect(got).toStrictEqual(['1', '2']);
    }, wait);

    expect(mock.frames.map(({ op }) => op)).toStrictEqual([2, 6]);

    stop();
    await done;
  });

  test('gets a message again that could not be saved', async () => {
    const { mock, got, now, stop, done } = await connect();
    now.broken = true;
    mock.tell('MESSAGE_CREATE', said({ id: '1' }));
    await vi.waitFor(() => {
      expect(got).toStrictEqual(['1']);
    }, wait);
    stop();
    await done;
  });

  test('begins again when Discord says that the session is lost', async () => {
    const { mock, stop, done } = await connect();
    for (const line of mock.lines) {
      line.send('{"op":9,"d":false}');
    }
    await vi.waitFor(() => {
      expect(mock.frames.map(({ op }) => op)).toStrictEqual([2, 2]);
    }, wait);
    stop();
    await done;
  });

  test('sends heartbeats, and connects again when nobody answers them', async () => {
    const { mock, stop, done } = await connect(200);
    await vi.waitFor(() => {
      expect(mock.frames.filter(({ op }) => op === 1).length).toBeGreaterThan(2);
    }, wait);
    mock.pulse.answers = false;
    await vi.waitFor(() => {
      expect(mock.frames.map(({ op }) => op)).toContain(6);
    }, wait);
    stop();
    await done;
  });

  test('does not try again when the token is wrong', async () => {
    const { mock, done } = await connect();
    drop(mock, 4004);

    await expect(done).rejects.toMatchObject({ reason: 'unauthorized', code: 'gateway 4004' });
  });

  test('stops, also while nobody answers', async () => {
    const { stop, done } = await connect();
    stop();

    await expect(done).resolves.toBeUndefined();
  });
});

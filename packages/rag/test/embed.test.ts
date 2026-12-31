import { createCache, createKeywords, createVectors } from '@lyen/core';
import type { Cache, Embedder, Logger } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import { createSearch, embed, similarity } from '#src/index';

type Fake = Embedder & { readonly embed: ReturnType<typeof vi.fn<Embedder['embed']>> };

function fake(id = 'fake', extra = 0): Fake {
  return {
    id,
    embed: vi.fn<Embedder['embed']>(async (texts) => texts.map((text) => [text.length, extra])),
  };
}

function broken(): Cache {
  return {
    get: vi.fn<Cache['get']>().mockRejectedValue(new Error('no cache')),
    set: vi.fn<Cache['set']>().mockRejectedValue(new Error('no cache')),
    delete: vi.fn<Cache['delete']>(),
  };
}

function logger(lines: string[]): Logger {
  function skip(): void {
    lines.push('other');
  }
  const log: Logger = {
    debug: skip,
    info: skip,
    warn: (...args: readonly unknown[]) => {
      lines.push(String(args.at(-1)));
    },
    error: skip,
    child: () => log,
  };
  return log;
}

const retry = { max: 2, delay: 0 };
const ttl = 60_000;

describe('texts as vectors', () => {
  test('gives one vector for a text, and a list for a list', async () => {
    const embedder = fake();

    await expect(embed(embedder, 'abc')).resolves.toStrictEqual([3, 0]);
    await expect(embed(embedder, ['a', 'bb'])).resolves.toStrictEqual([
      [1, 0],
      [2, 0],
    ]);
    await expect(embed(embedder, [])).resolves.toStrictEqual([]);
    expect(embedder.embed).toHaveBeenCalledTimes(2);
  });

  test('sends a text that is repeated once', async () => {
    const embedder = fake();

    await expect(embed(embedder, ['a', 'bb', 'a'])).resolves.toStrictEqual([
      [1, 0],
      [2, 0],
      [1, 0],
    ]);
    expect(embedder.embed).toHaveBeenCalledWith(['a', 'bb'], expect.any(AbortSignal));
  });

  test('tries again after a failure that may pass, and says so', async () => {
    const embedder = fake();
    const lines: string[] = [];
    const log = logger(lines);
    embedder.embed.mockRejectedValueOnce(new Error('busy'));

    await expect(embed(embedder, 'abc', { retry, log })).resolves.toStrictEqual([3, 0]);
    expect(lines).toStrictEqual(['Embedding failed, retrying']);

    embedder.embed.mockRejectedValue(new Error('offline'));

    await expect(embed(embedder, 'abc', { retry })).rejects.toThrow('offline');
    expect(embedder.embed).toHaveBeenCalledTimes(2 + 3);
  });

  test('retries without being asked to', async () => {
    vi.useFakeTimers();
    const embedder = fake();
    embedder.embed.mockRejectedValueOnce(new Error('busy'));
    const res = embed(embedder, 'abc');
    await vi.runAllTimersAsync();
    vi.useRealTimers();

    await expect(res).resolves.toStrictEqual([3, 0]);
  });

  test('does not try again when it is hopeless', async () => {
    const embedder = fake();
    embedder.embed.mockRejectedValue(Object.assign(new Error('wrong key'), { isRetryable: false }));

    await expect(embed(embedder, 'abc', { retry })).rejects.toThrow('wrong key');
    expect(embedder.embed).toHaveBeenCalledTimes(1);
  });

  test('stops when it is aborted, also while it waits', async () => {
    const embedder = fake();
    const stop = new AbortController();
    embedder.embed.mockRejectedValue(new Error('busy'));
    const res = embed(embedder, 'abc', {
      retry: { max: 5, delay: 60_000 },
      signal: stop.signal,
    });
    setTimeout(() => {
      stop.abort(new Error('enough'));
    }, 5);

    await expect(res).rejects.toThrow('enough');
    await expect(embed(embedder, 'abc', { signal: stop.signal })).rejects.toThrow('enough');
    expect(embedder.embed).toHaveBeenCalledTimes(1);
  });

  test('rejects if there is not one vector for each text', async () => {
    const embedder = fake();
    embedder.embed.mockResolvedValue([[1]]);

    await expect(embed(embedder, ['a', 'b'])).rejects.toThrow('1 vectors for 2 texts');
  });

  test('sends only what is not in the cache', async () => {
    const embedder = fake();
    const cached = { cache: createCache(), ttl };
    await embed(embedder, ['a', 'bb'], { cached });

    await expect(embed(embedder, ['bb', 'ccc'], { cached })).resolves.toStrictEqual([
      [2, 0],
      [3, 0],
    ]);
    await expect(embed(embedder, 'a', { cached })).resolves.toStrictEqual([1, 0]);
    expect(embedder.embed.mock.calls.map(([texts]) => texts)).toStrictEqual([['a', 'bb'], ['ccc']]);
  });

  test('keeps a vector only for its time to live', async () => {
    vi.useFakeTimers();
    const embedder = fake();
    const cached = { cache: createCache(), ttl };
    await embed(embedder, 'a', { cached });
    vi.advanceTimersByTime(ttl + 1);
    await embed(embedder, 'a', { cached });
    vi.useRealTimers();

    expect(embedder.embed).toHaveBeenCalledTimes(2);
  });

  test('does not mix models, or settings with another key', async () => {
    const cache = createCache();
    await embed(fake('one', 1), 'a', { cached: { cache, ttl } });

    await expect(embed(fake('two', 2), 'a', { cached: { cache, ttl } })).resolves.toStrictEqual([
      1, 2,
    ]);
    await expect(
      embed(fake('one', 3), 'a', { cached: { cache, ttl, key: 'query' } }),
    ).resolves.toStrictEqual([1, 3]);
  });

  test.each([[[]], [['1']], [[Number.NaN]], ['text'], [{ vector: [1] }]])(
    'asks again if the cache holds %j',
    async (value) => {
      const cache = createCache();
      const get = vi.fn<Cache['get']>().mockResolvedValue(value);

      await expect(
        embed(fake(), 'abc', { cached: { cache: { ...cache, get }, ttl } }),
      ).resolves.toStrictEqual([3, 0]);
      expect(get).toHaveBeenCalledTimes(1);
    },
  );

  test('goes on when the cache fails, and says so once for each step', async () => {
    const lines: string[] = [];
    const log = logger(lines);
    const cached = { cache: broken(), ttl };

    await expect(embed(fake(), ['a', 'bb'], { cached, log })).resolves.toStrictEqual([
      [1, 0],
      [2, 0],
    ]);
    expect(lines).toStrictEqual(['Cache failed', 'Cache failed']);
  });

  test('a search embeds in the same way', async () => {
    const embedder = fake();
    const cached = { cache: createCache(), ttl };
    const base = { embedder, keywords: createKeywords(), cached, retry };
    embedder.embed.mockRejectedValueOnce(new Error('busy'));
    await createSearch({ ...base, vectors: createVectors() }).add([{ id: 'a', text: 'cat' }]);
    const search = createSearch({ ...base, vectors: createVectors() });
    await search.add([{ id: 'a', text: 'cat' }]);

    await expect(search.find('cat')).resolves.toMatchObject([{ doc: 'a', score: 1 }]);
    expect(embedder.embed).toHaveBeenCalledTimes(2);
  });

  test('compares two vectors by their direction', () => {
    expect(similarity([1, 0], [2, 0])).toBeCloseTo(1);
    expect(similarity([1, 0], [0, 3])).toBe(0);
    expect(similarity([1, 1], [-1, -1])).toBeCloseTo(-1);
    expect(similarity([0, 0], [1, 1])).toBe(0);
    expect(() => similarity([1], [1, 2])).toThrow('length 1 and 2');
  });
});

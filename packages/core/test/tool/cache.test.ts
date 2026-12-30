import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createCache, createKit } from '#src/index';
import type { Cache } from '#src/index';
import { log } from '#test/log';

type Deps = { bank: { rate(code: string): Promise<number | undefined> }; user: string };

const { tool, start } = createKit<Deps>();

const rates = new Map([
  ['EUR', 1.08],
  ['USD', 1],
]);

async function down(): Promise<never> {
  throw new Error('cache is down');
}

const failing: Cache = { get: down, set: down, delete: down };

const find = vi.fn<Deps['bank']['rate']>(async (code) => rates.get(code));

const rate = tool({
  id: 'rate',
  name: 'Rate',
  description: 'Finds an exchange rate',
  input: z.object({ code: z.string() }),
  needs: ['bank', 'user'],
  cache: { ttl: 1000, key: ({ input, deps }) => `${deps.user}/${input.code}` },
  run: async ({ input, deps }) => deps.bank.rate(input.code),
});

const base = { tools: { rate }, deps: { bank: { rate: find } }, log };
const ada = { context: { user: 'ada' } };
const bob = { context: { user: 'bob' } };

describe('caching', () => {
  test('a result is reused until it is too old', async () => {
    const app = start({ ...base, context: ['user'] });
    const now = vi.spyOn(Date, 'now').mockReturnValue(0);
    find.mockClear();

    await app.run('rate', { code: 'EUR' }, ada);

    await expect(app.run('rate', { code: 'EUR' }, ada)).resolves.toBe(1.08);
    expect(find).toHaveBeenCalledTimes(1);

    now.mockReturnValue(1000);
    await app.run('rate', { code: 'EUR' }, ada);
    now.mockRestore();

    expect(find).toHaveBeenCalledTimes(2);
  });

  test('another key is not reused', async () => {
    const app = start({ ...base, context: ['user'] });
    find.mockClear();
    await app.run('rate', { code: 'EUR' }, ada);
    await app.run('rate', { code: 'EUR' }, bob);
    await app.run('rate', { code: 'USD' }, bob);

    expect(find).toHaveBeenCalledTimes(3);
  });

  test('a result of undefined is kept, and a failure is not', async () => {
    const app = start({ ...base, context: ['user'] });
    find.mockClear();
    find.mockRejectedValueOnce(new Error('offline'));

    await expect(app.run('rate', { code: 'none' }, ada)).rejects.toThrow('offline');

    await app.run('rate', { code: 'none' }, ada);

    await expect(app.run('rate', { code: 'none' }, ada)).resolves.toBeUndefined();
    expect(find).toHaveBeenCalledTimes(2);
  });

  test('a cache that fails does not stop the run', async () => {
    const app = start({ ...base, context: ['user'], cache: failing });

    await expect(app.run('rate', { code: 'EUR' }, ada)).resolves.toBe(1.08);
  });

  test('the value unused for longest goes first', async () => {
    const cache = createCache({ max: 2 });
    await cache.set('a', 1, 1000);
    await cache.set('b', 2, 1000);
    await cache.get('a');
    await cache.set('c', 3, 1000);

    await expect(
      Promise.all(['a', 'b', 'c'].map(async (key) => cache.get(key))),
    ).resolves.toStrictEqual([1, undefined, 3]);
  });
});

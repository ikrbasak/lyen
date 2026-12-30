import { describe, expect, test } from 'vitest';
import { createStore } from '#src/index';

describe('the store in memory', () => {
  test('add writes only once', async () => {
    const store = createStore();
    const added = [await store.add('a', 1), await store.add('a', 2)];

    expect(added).toStrictEqual([true, false]);
    await expect(store.get('a')).resolves.toBe(1);
  });

  test('a list can start after a key and stop at either end', async () => {
    const store = createStore();
    for (const key of ['b/3', 'b/1', 'a/1', 'b/2']) {
      await store.set(key, key);
    }
    const all = ['b/1', 'b/2', 'b/3'];
    async function keys(opts?: Parameters<typeof store.list>[1]): Promise<readonly string[]> {
      const list = await store.list('b/', opts);
      return list.map(({ key }) => key);
    }

    await expect(keys()).resolves.toStrictEqual(all);
    await expect(keys({ first: 2 })).resolves.toStrictEqual(['b/1', 'b/2']);
    await expect(keys({ last: 2 })).resolves.toStrictEqual(['b/2', 'b/3']);
    await expect(keys({ after: 'b/1', first: 1 })).resolves.toStrictEqual(['b/2']);
  });
});

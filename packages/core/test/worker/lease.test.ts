import { describe, expect, test, vi } from 'vitest';
import { createStore, takeLease } from '#src/index';

const long = 60_000;

describe('a lease on a name', () => {
  test('has one holder, until it is released', async () => {
    const store = createStore();
    const all = await Promise.all([takeLease(store, 'a', long), takeLease(store, 'a', long)]);
    const other = await takeLease(store, 'b', long);
    const holder = all.find(({ until }) => until === undefined);
    await holder?.lease?.release();
    const next = await takeLease(store, 'a', long);
    await Promise.all([other.lease?.release(), next.lease?.release()]);

    expect(all.map(({ until }) => typeof until).toSorted()).toStrictEqual(['number', 'undefined']);
    expect(other).toHaveProperty('lease');
    expect(next).toHaveProperty('lease');
  });

  test('tells its holder when another process took over', async () => {
    const store = createStore();
    const { lease } = await takeLease(store, 'a', 90);
    await store.clear('lease/');
    await vi.waitFor(
      () => {
        expect(lease?.lost).toMatchObject({ aborted: true });
      },
      { timeout: 5000 },
    );

    expect({ held: await lease?.held() }).toStrictEqual({ held: false });
  });
});

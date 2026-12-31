import type { Cache, Keywords, Store, Vectors } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { sqlite } from '#src/index';

describe('the types of SQLite services', () => {
  test('each fits its service', () => {
    expectTypeOf(sqlite).returns.toExtend<{
      store: Store;
      cache: Cache;
      vectors: Vectors;
      keywords: Keywords;
    }>();
  });

  test('a path is required', () => {
    // @ts-expect-error there is no default file
    expectTypeOf(sqlite()).not.toBeAny();
  });
});

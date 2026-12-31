import type { Cache, Events, Keywords, Store, Vectors } from '@lyen/core';
import type { Pool as PgPool } from 'pg';
import { describe, expectTypeOf, test } from 'vitest';
import { keywords, pgvector, postgres } from '#src/index';
import type { Pool } from '#src/index';

describe('the types of Postgres services', () => {
  test('each fits its service', () => {
    expectTypeOf(postgres).returns.resolves.toExtend<{
      store: Store;
      cache: Cache;
      events: Events;
    }>();
    expectTypeOf(pgvector).returns.resolves.toEqualTypeOf<Vectors>();
    expectTypeOf(keywords).returns.resolves.toEqualTypeOf<Keywords>();
  });

  test('a pool of pg fits', () => {
    expectTypeOf<PgPool>().toExtend<Pool>();
  });

  test('keywords have no length', () => {
    // @ts-expect-error only vectors have a length
    const opts: Parameters<typeof keywords>[1] = { size: 2 };

    expectTypeOf(opts).not.toBeAny();
  });

  test('the length of vectors is required', () => {
    expectTypeOf<{ table: string }>().not.toExtend<Parameters<typeof pgvector>[1]>();
  });
});

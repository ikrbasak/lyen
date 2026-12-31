import type { Cache, Events, Store, Vectors } from '@lyen/core';
import type { Pool as PgPool } from 'pg';
import { describe, expectTypeOf, test } from 'vitest';
import { pgvector, postgres } from '#src/index';
import type { Pool } from '#src/index';

describe('the types of Postgres services', () => {
  test('each fits its service', () => {
    expectTypeOf(postgres).returns.resolves.toExtend<{
      store: Store;
      cache: Cache;
      events: Events;
    }>();
    expectTypeOf(pgvector).returns.resolves.toEqualTypeOf<Vectors>();
  });

  test('a pool of pg fits', () => {
    expectTypeOf<PgPool>().toExtend<Pool>();
  });

  test('the length of vectors is required', () => {
    expectTypeOf<{ table: string }>().not.toExtend<Parameters<typeof pgvector>[1]>();
  });
});

import type { Cache, Events, Store } from '@lyen/core';
import type { RedisClientType } from 'redis';
import { describe, expectTypeOf, test } from 'vitest';
import { redis } from '#src/index';
import type { Client } from '#src/index';

describe('the types of Redis services', () => {
  test('each fits its service', () => {
    expectTypeOf(redis).returns.toExtend<{ store: Store; cache: Cache; events: Events }>();
  });

  test('a client of redis fits', () => {
    expectTypeOf<RedisClientType>().toExtend<Client>();
  });

  test('a client is required', () => {
    // @ts-expect-error there is no default server
    expectTypeOf(redis()).not.toBeAny();
  });
});

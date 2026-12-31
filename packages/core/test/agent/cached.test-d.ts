import { describe, expectTypeOf, test } from 'vitest';
import { cached, createCache, createKit, mockModel } from '#src/index';
import type { Model } from '#src/index';

type Deps = { user: string };

const { agent } = createKit<Deps>();
const cache = createCache();
const model = mockModel([]);

describe('cached types', () => {
  test('it takes any model and returns one', () => {
    expectTypeOf(cached(model, { cache, ttl: 1 })).toEqualTypeOf<Model>();
  });

  test('a cache and a time to live are required', () => {
    // @ts-expect-error ttl is missing
    expectTypeOf(cached(model, { cache })).toEqualTypeOf<Model>();
    // @ts-expect-error cache is missing
    expectTypeOf(cached(model, { ttl: 1 })).toEqualTypeOf<Model>();
  });

  test('the key can come from the dependencies of an agent', () => {
    const chat = agent({
      id: 'chat',
      name: 'chat',
      description: 'chat',
      needs: ['user'],
      model: ({ deps }) => cached(model, { cache, ttl: 1, key: deps.user }),
      instructions: '',
    });

    expectTypeOf(chat.needs).toEqualTypeOf<readonly 'user'[]>();
  });
});

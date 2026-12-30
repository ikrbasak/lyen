import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit } from '#src/index';

const { tool } = createKit<{ user: string; db: { find(): string } }>();
const base = { id: 'a', name: 'A', description: 'Does a', input: z.object({ id: z.string() }) };

describe('the cache of a tool', () => {
  test('the key gets the parsed input and the declared deps', () => {
    tool({
      ...base,
      needs: ['user'],
      cache: {
        ttl: 1000,
        key: ({ input, deps }) => {
          expectTypeOf(input).toEqualTypeOf<{ id: string }>();
          expectTypeOf(deps).toEqualTypeOf<{ user: string }>();

          return input.id;
        },
      },
      run: async () => 1,
    });
  });

  test('a key is required', () => {
    const def = { ...base, needs: ['user'], run: async () => 1 } as const;

    // @ts-expect-error without a key, users could see the results of others
    expectTypeOf(tool({ ...def, cache: { ttl: 1000 } })).not.toBeAny();
  });
});

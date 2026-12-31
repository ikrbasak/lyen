import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit } from '#src/index';
import { log } from '#test/log';

const { tool, start } = createKit<object>();
const size = tool({
  id: 'size',
  name: 'Size',
  description: 'Counts',
  input: z.string(),
  needs: [],
  run: async ({ input }) => input.length,
});
const app = start({ tools: { size }, log });

describe('watch types', () => {
  test('the input and the result have the types of the tool', () => {
    const stop = app.watch('size', ({ id, input, data }) => {
      expectTypeOf(id).toEqualTypeOf<string>();
      expectTypeOf(input).toEqualTypeOf<string>();
      expectTypeOf(data).toEqualTypeOf<number>();
    });

    expectTypeOf(stop).toEqualTypeOf<() => void>();
  });

  test('a function that needs something else does not fit', () => {
    // @ts-expect-error the result is a number
    expectTypeOf(app.watch('size', ({ data }: { data: string }) => data)).not.toBeAny();
    // @ts-expect-error there is no such tool
    expectTypeOf(app.watch('other', () => 1)).not.toBeAny();
  });
});

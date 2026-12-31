import { createStore } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createFeedback } from '#src/index';

const about = { id: 'a', name: 'A', description: 'Tests' } as const;
const store = createStore();

describe('feedback types', () => {
  test('the schemas type what is given and what is read', async () => {
    const size = z.string().transform(Number);
    const box = createFeedback({ ...about, store, input: z.string(), data: size });
    const [first] = await box.list({ below: 0.5 });

    expectTypeOf(first?.input).toEqualTypeOf<string | undefined>();
    expectTypeOf(first?.correction).toEqualTypeOf<number | undefined>();
    expectTypeOf(box.add({ run: 'one', correction: '5' })).not.toBeAny();
    // @ts-expect-error the schema takes a text
    expectTypeOf(box.add({ run: 'one', correction: 5 })).not.toBeAny();
    // @ts-expect-error the run is missing
    expectTypeOf(box.add({ score: 1 })).not.toBeAny();
  });

  test('without a schema there is no input, data or correction', () => {
    const box = createFeedback({ ...about, store });

    expectTypeOf(box.add({ run: 'one', score: true, comment: 'Good' })).not.toBeAny();
    // @ts-expect-error there is no schema for it
    expectTypeOf(box.add({ run: 'one', correction: 'a' })).not.toBeAny();
    // @ts-expect-error a description is required
    expectTypeOf(createFeedback({ id: 'a', name: 'A', store })).not.toBeAny();
  });
});

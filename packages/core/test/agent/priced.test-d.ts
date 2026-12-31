import { describe, expectTypeOf, test } from 'vitest';
import { mockModel, priced } from '#src/index';
import type { Model } from '#src/index';

describe('price types', () => {
  test('a price needs both directions, and gives a model', () => {
    const model = mockModel([]);

    expectTypeOf(priced(model, { input: 1, output: 2 })).toEqualTypeOf<Model>();
    // @ts-expect-error there is no price for output
    expectTypeOf(priced(model, { input: 1 })).toEqualTypeOf<Model>();
  });
});

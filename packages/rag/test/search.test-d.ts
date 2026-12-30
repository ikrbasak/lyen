import type { Embedder, Vectors } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { createSearch } from '#src/index';
import type { Hit, Search } from '#src/index';

declare const embedder: Embedder;
declare const vectors: Vectors;

describe('search types', () => {
  test('finds typed hits', () => {
    expectTypeOf(createSearch({ embedder, vectors })).toEqualTypeOf<Search>();
    expectTypeOf<Search['find']>().returns.resolves.toEqualTypeOf<readonly Hit[]>();
  });

  test('needs a model for vectors, and plain data', () => {
    const search = createSearch({ embedder, vectors });

    // @ts-expect-error there is no embedder
    expectTypeOf(createSearch({ vectors })).not.toBeAny();
    // @ts-expect-error a list cannot be filtered by
    expectTypeOf(search.add([{ id: 'a', text: 'a', data: { tags: ['a'] } }])).not.toBeAny();
  });
});

import type { Embedder, Keywords, Vectors } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { createSearch } from '#src/index';
import type { Hit, Search } from '#src/index';

declare const embedder: Embedder;
declare const vectors: Vectors;
declare const keywords: Keywords;

describe('search types', () => {
  test('finds typed hits', () => {
    expectTypeOf(createSearch({ embedder, vectors })).toEqualTypeOf<Search>();
    expectTypeOf<Search['find']>().returns.resolves.toEqualTypeOf<readonly Hit[]>();
  });

  test('searches by meaning, by keywords or by both', () => {
    expectTypeOf(createSearch({ keywords })).toEqualTypeOf<Search>();
    expectTypeOf(createSearch({ embedder, vectors, keywords })).toEqualTypeOf<Search>();
  });

  test('half of a way to search does not compile', () => {
    // @ts-expect-error there is nothing to search in
    expectTypeOf(createSearch({})).not.toBeAny();
    // @ts-expect-error there is no place for the vectors
    expectTypeOf(createSearch({ embedder })).not.toBeAny();
    // @ts-expect-error keywords need no embedder, and the vectors are missing
    expectTypeOf(createSearch({ embedder, keywords })).not.toBeAny();
    // @ts-expect-error the vectors have no embedder
    expectTypeOf(createSearch({ vectors, keywords })).not.toBeAny();
    // @ts-expect-error vectors are not keywords
    expectTypeOf(createSearch({ keywords: vectors })).not.toBeAny();
  });

  test('a document has a text or pages', () => {
    const search = createSearch({ keywords });

    expectTypeOf(search.add([{ id: 'a', pages: [{ page: 1, text: 'a' }] }])).resolves.toBeVoid();
    expectTypeOf<Hit['page']>().toEqualTypeOf<number | undefined>();
    // @ts-expect-error there is nothing to search in
    expectTypeOf(search.add([{ id: 'a' }])).not.toBeAny();
  });

  test('needs a model for vectors, and plain data', () => {
    const search = createSearch({ embedder, vectors });

    // @ts-expect-error there is no embedder
    expectTypeOf(createSearch({ vectors })).not.toBeAny();
    // @ts-expect-error a list cannot be filtered by
    expectTypeOf(search.add([{ id: 'a', text: 'a', data: { tags: ['a'] } }])).not.toBeAny();
  });
});

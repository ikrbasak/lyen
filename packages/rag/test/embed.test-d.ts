import type { Cache, Embedder, Keywords, Vectors } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { createSearch, embed, similarity } from '#src/index';

declare const embedder: Embedder;
declare const cache: Cache;
declare const keywords: Keywords;
declare const vectors: Vectors;
declare const texts: readonly string[];

describe('embed types', () => {
  test('one text gives one vector, and a list gives a list', () => {
    expectTypeOf(embed(embedder, 'a')).resolves.toEqualTypeOf<readonly number[]>();
    expectTypeOf(embed(embedder, texts)).resolves.toEqualTypeOf<readonly (readonly number[])[]>();
    expectTypeOf(similarity([1], [1])).toBeNumber();
  });

  test('a list is not one vector', () => {
    // @ts-expect-error these are two vectors
    expectTypeOf(similarity(embed(embedder, ['a', 'b']), [1])).not.toBeAny();
    // @ts-expect-error only texts have a meaning
    expectTypeOf(embed(embedder, 1)).not.toBeAny();
  });

  test('a cache needs a time to live', () => {
    expectTypeOf(embed(embedder, 'a', { cached: { cache, ttl: 1 } })).not.toBeAny();
    // @ts-expect-error nobody said how long to keep it
    expectTypeOf(embed(embedder, 'a', { cached: { cache } })).not.toBeAny();
  });

  test('a search takes the same settings, if it has an embedder', () => {
    const cached = { cache, ttl: 1 };

    expectTypeOf(createSearch({ embedder, vectors, cached, retry: { max: 1 } })).not.toBeAny();
    // @ts-expect-error there is nothing to embed
    expectTypeOf(createSearch({ keywords, cached })).not.toBeAny();
  });
});

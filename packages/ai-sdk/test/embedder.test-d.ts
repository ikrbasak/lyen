import type { EmbeddingModelV4, LanguageModelV4 } from '@ai-sdk/provider';
import type { Embedder } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { embedder } from '#src/index';

declare const small: EmbeddingModelV4;
declare const chat: LanguageModelV4;

describe('embedder types', () => {
  test('only takes an embedding model', () => {
    expectTypeOf(embedder(small)).toEqualTypeOf<Embedder>();
    // @ts-expect-error a language model gives no vectors
    expectTypeOf(embedder(chat)).toEqualTypeOf<Embedder>();
  });
});

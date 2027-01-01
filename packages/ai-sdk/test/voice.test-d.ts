import type { EmbeddingModelV4, SpeechModelV4, TranscriptionModelV4 } from '@ai-sdk/provider';
import type { Listener, Speaker } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { listener, speaker } from '#src/index';

declare const mouth: SpeechModelV4;
declare const ear: TranscriptionModelV4;
declare const other: EmbeddingModelV4;

describe('types of models for sound', () => {
  test('each takes only its own kind of model', () => {
    expectTypeOf(speaker(mouth, { format: 'wav' })).toEqualTypeOf<Speaker>();
    expectTypeOf(listener(ear)).toEqualTypeOf<Listener>();
    // @ts-expect-error an embedding model does not speak
    expectTypeOf(speaker(other)).toEqualTypeOf<Speaker>();
    // @ts-expect-error a speech model does not listen
    expectTypeOf(listener(mouth)).toEqualTypeOf<Listener>();
  });

  test('a format that no provider knows is refused', () => {
    // @ts-expect-error there is no such format
    expectTypeOf(speaker(mouth, { format: 'midi' })).toEqualTypeOf<Speaker>();
  });
});

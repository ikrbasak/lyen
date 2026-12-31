import type { LanguageModelV4, ProviderV4 } from '@ai-sdk/provider';
import type { Model } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { router } from '#src/index';

// Written like the providers of the AI SDK: known ids, and any other text.
type Id = 'small' | 'large' | (string & Record<never, never>);
type Known = ((id: Id) => LanguageModelV4) & ProviderV4;

declare const openai: Known;
declare const gateway: ProviderV4;

describe('router types', () => {
  const model = router({ openai, gateway });

  test('names start with a provider that was passed', () => {
    expectTypeOf(model('openai/small')).toEqualTypeOf<Model>();
    expectTypeOf(model('openai/brand-new')).toEqualTypeOf<Model>();
    expectTypeOf(model('gateway/openai/small')).toEqualTypeOf<Model>();
    // @ts-expect-error there is no such provider
    expectTypeOf(model('google/small')).toEqualTypeOf<Model>();
    // @ts-expect-error a provider is missing
    expectTypeOf(model('small')).toEqualTypeOf<Model>();
  });

  test('files go to one of three places', () => {
    expectTypeOf(router({ openai }, { files: 'none' })).returns.toEqualTypeOf<Model>();
    // @ts-expect-error there is no such place
    expectTypeOf(router({ openai }, { files: 'picture' })).returns.toEqualTypeOf<Model>();
  });
});

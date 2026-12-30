import { describe, expect, test, vi } from 'vitest';
import type { Provider } from '#src/index';
import { router } from '#src/index';

describe('model router', () => {
  test('splits a name at its first slash', () => {
    const languageModel = vi.fn<Provider['languageModel']>((modelId) => ({
      specificationVersion: 'v4',
      provider: 'gateway',
      modelId,
      supportedUrls: {},
      doGenerate: vi.fn<() => never>(),
      doStream: vi.fn<() => never>(),
    }));
    const model = router({ gateway: { languageModel } });

    expect(model('gateway/openai/gpt-5').id).toBe('gateway/openai/gpt-5');
    expect(languageModel).toHaveBeenCalledWith('openai/gpt-5');
    // @ts-expect-error there is no such provider
    expect(() => model('other/a')).toThrow('No provider for "other/a". Known: gateway');
  });
});

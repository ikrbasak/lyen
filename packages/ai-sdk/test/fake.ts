import type { LanguageModelV4, LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { vi } from 'vitest';
import type { Mock } from 'vitest';

export function finish(unified: 'stop' | 'tool-calls'): LanguageModelV4StreamPart {
  return {
    type: 'finish',
    finishReason: { unified, raw: undefined },
    usage: {
      inputTokens: { total: 7, noCache: 4, cacheRead: 3, cacheWrite: 0 },
      outputTokens: { total: 2, text: 2, reasoning: 0 },
    },
  };
}

// A provider that sends scripted parts, and records what it is asked.
export type Fake = {
  readonly source: LanguageModelV4;
  readonly doStream: Mock<LanguageModelV4['doStream']>;
};

export function fake(...turns: readonly LanguageModelV4StreamPart[][]): Fake {
  const doStream = vi.fn<LanguageModelV4['doStream']>();
  for (const parts of turns) {
    doStream.mockResolvedValueOnce({ stream: ReadableStream.from(parts) });
  }
  const source: LanguageModelV4 = {
    specificationVersion: 'v4',
    provider: 'fake',
    modelId: 'one',
    supportedUrls: {},
    doGenerate: vi.fn<LanguageModelV4['doGenerate']>(),
    doStream,
  };
  return { source, doStream };
}

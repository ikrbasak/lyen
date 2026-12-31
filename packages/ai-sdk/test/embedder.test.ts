import type { EmbeddingModelV4 } from '@ai-sdk/provider';
import { describe, expect, test, vi } from 'vitest';
import { embedder } from '#src/index';

type Embed = EmbeddingModelV4['doEmbed'];

function fake(doEmbed: Embed, supportsParallelCalls = true): EmbeddingModelV4 {
  return {
    specificationVersion: 'v4',
    provider: 'fake',
    modelId: 'small',
    maxEmbeddingsPerCall: 2,
    supportsParallelCalls,
    doEmbed,
  };
}

async function size({ values }: Parameters<Embed>[0]): Promise<Awaited<ReturnType<Embed>>> {
  return { embeddings: values.map((value) => [value.length]), warnings: [] };
}

const { signal } = new AbortController();

describe('embedding models', () => {
  test.each([true, false])('long lists are split and stay in order, parallel: %s', async (many) => {
    const doEmbed = vi.fn<Embed>(size);
    const model = embedder(fake(doEmbed, many), { dimensions: 1 });

    await expect(model.embed(['a', 'bb', 'ccc', 'dddd', 'eeeee'], signal)).resolves.toStrictEqual([
      [1],
      [2],
      [3],
      [4],
      [5],
    ]);
    expect([model.id, embedder(fake(doEmbed)).id]).toStrictEqual(['fake/small/1', 'fake/small']);
    expect(doEmbed).toHaveBeenCalledTimes(3);
    expect(doEmbed).toHaveBeenCalledWith({
      values: ['a', 'bb'],
      abortSignal: signal,
      dimensions: 1,
    });
  });

  test('nothing to embed asks nobody', async () => {
    const doEmbed = vi.fn<Embed>(size);

    await expect(embedder(fake(doEmbed)).embed([], signal)).resolves.toStrictEqual([]);
    expect(doEmbed).not.toHaveBeenCalled();
  });

  test('a missing vector is an error', async () => {
    const model = embedder(fake(async () => ({ embeddings: [], warnings: [] })));

    await expect(model.embed(['a'], signal)).rejects.toThrow('returned 0 vectors for 1 texts');
  });
});

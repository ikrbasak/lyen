import type { EmbeddingModelV4, SharedV4ProviderOptions } from '@ai-sdk/provider';
import type { Embedder } from '@lyen/core';
import { calmly } from '#src/failure';

const cfg = { parallel: 5 } as const;

/** Settings for {@link embedder}. */
export type EmbedderOptions = {
  /** The length of the vectors, for models that let you choose. */
  readonly dimensions?: number;
  /** Options for one provider, by its name. */
  readonly extra?: SharedV4ProviderOptions;
};

function split<TItem>(items: readonly TItem[], size: number): readonly (readonly TItem[])[] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_item, at) =>
    items.slice(at * size, (at + 1) * size),
  );
}

/**
 * Turns an embedding model of the AI SDK into one for Lyen. It splits long
 * lists into calls that the model accepts. Rejects if the provider fails, or
 * returns another number of vectors than it got texts.
 *
 * @param model - From an AI SDK provider.
 * @param opts - Settings for every call.
 * @returns An embedder for memory and search.
 *
 * @example
 * ```ts
 * const vectors = createVectors();
 * const recall = { embedder: embedder(openai.embedding("text-embedding-3-small")), vectors };
 * const memory = createMemory({ store, recall });
 * ```
 */
export function embedder(model: EmbeddingModelV4, opts: EmbedderOptions = {}): Embedder {
  const { dimensions, extra } = opts;
  // Vectors of another length must not be mistaken for these, for example in a cache.
  const size = dimensions === undefined ? '' : `/${dimensions}`;
  const id = `${model.provider}/${model.modelId}${size}`;

  async function call(
    texts: readonly string[],
    signal: AbortSignal,
  ): Promise<readonly (readonly number[])[]> {
    const { embeddings } = await calmly(async () =>
      model.doEmbed({
        values: [...texts],
        abortSignal: signal,
        ...(dimensions !== undefined && { dimensions }),
        ...(extra && { providerOptions: extra }),
      }),
    );
    if (embeddings.length !== texts.length) {
      throw new Error(`${id} returned ${embeddings.length} vectors for ${texts.length} texts`);
    }
    return embeddings;
  }

  const res: Embedder = {
    id,
    embed: async (texts, signal) => {
      const max = (await model.maxEmbeddingsPerCall) ?? texts.length;
      const calls = split(texts, Math.max(1, Math.min(max, texts.length)));
      const rounds = split(calls, (await model.supportsParallelCalls) ? cfg.parallel : 1);
      const all: (readonly number[])[] = [];
      for (const round of rounds) {
        const lists = await Promise.all(round.map(async (list) => call(list, signal)));
        all.push(...lists.flat());
      }
      return all;
    },
  };
  return res;
}

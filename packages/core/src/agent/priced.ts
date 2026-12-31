import type { Model, ModelPart, Usage } from '#src/agent/model';

const cfg = { per: 1_000_000 } as const;

/** What a million tokens cost, in any currency, as long as all prices use the same one. */
export type Price = {
  readonly input: number;
  readonly output: number;
  /** Input that was read from the provider's cache. The price of `input` by default. */
  readonly cached?: number;
  /** Input that was written to the provider's cache. The price of `input` by default. */
  readonly written?: number;
};

function costof({ input, output, cached, written = 0 }: Usage, price: Price): number {
  const plain = Math.max(0, input - cached - written);
  const total =
    plain * price.input +
    cached * (price.cached ?? price.input) +
    written * (price.written ?? price.input) +
    output * price.output;
  return total / cfg.per;
}

/**
 * Gives a model a price, so that `usage.cost` of a reply says what it cost, and
 * an agent can have a `limit.cost`. Lyen knows no prices, because they change
 * and depend on your contract. It is a model itself, so it fits wherever one does.
 *
 * @param model - The model.
 * @param price - What a million tokens cost.
 * @returns A model with the same `id`.
 *
 * @example
 * ```ts
 * const model = priced(router("openai/gpt-5"), { input: 1.25, output: 10, cached: 0.125 });
 * const chat = agent({ ...rest, model, limit: { cost: 0.5 } });
 * ```
 */
export function priced(model: Model, price: Price): Model {
  const res: Model = {
    id: model.id,
    async *stream(req): AsyncGenerator<ModelPart> {
      for await (const part of model.stream(req)) {
        yield part.type === 'finish'
          ? { ...part, usage: { ...part.usage, cost: costof(part.usage, price) } }
          : part;
      }
    },
  };
  return res;
}

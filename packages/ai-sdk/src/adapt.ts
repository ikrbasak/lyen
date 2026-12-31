import type { LanguageModelV4, LanguageModelV4StreamPart } from '@ai-sdk/provider';
import type { Model, ModelPart, Reason, Usage } from '@lyen/core';
import { options } from '#src/request';

const reasons: Readonly<Record<string, Reason>> = {
  stop: 'stop',
  length: 'length',
  'content-filter': 'filter',
  'tool-calls': 'calls',
  error: 'error',
};

type Part<TType> = Extract<LanguageModelV4StreamPart, { type: TType }>;

function usage({ usage: from }: Part<'finish'>): Usage {
  const { cacheWrite: written } = from.inputTokens;
  return {
    input: from.inputTokens.total ?? 0,
    output: from.outputTokens.total ?? 0,
    cached: from.inputTokens.cacheRead ?? 0,
    ...(written !== undefined && { written }),
  };
}

// A model can write broken JSON. The text then fails the tool's own check, so
// the model reads what is wrong and tries again.
function decode(text: string): unknown {
  try {
    return JSON.parse(text === '' ? '{}' : text);
  } catch {
    return text;
  }
}

function piece(type: 'text' | 'reasoning', id: string, text: string, meta: unknown): ModelPart {
  return { type, text, block: id, ...(meta !== undefined && { meta }) };
}

function call(part: Part<'tool-call'>): ModelPart | undefined {
  const { toolCallId: id, toolName: name, input, providerMetadata: meta } = part;
  // The provider has already run its own tools.
  if (part.providerExecuted === true) {
    return undefined;
  }
  return { type: 'call', id, name, input: decode(input), ...(meta && { meta }) };
}

function convert(part: LanguageModelV4StreamPart): ModelPart | undefined {
  if (part.type === 'text-delta') {
    return piece('text', part.id, part.delta, part.providerMetadata);
  }
  if (part.type === 'reasoning-delta') {
    return piece('reasoning', part.id, part.delta, part.providerMetadata);
  }
  // A start or an end only matters if it has data that the provider needs back.
  if (part.type === 'text-start' || part.type === 'text-end') {
    return part.providerMetadata && piece('text', part.id, '', part.providerMetadata);
  }
  if (part.type === 'reasoning-start' || part.type === 'reasoning-end') {
    return part.providerMetadata && piece('reasoning', part.id, '', part.providerMetadata);
  }
  if (part.type === 'tool-call') {
    return call(part);
  }
  if (part.type === 'finish') {
    const reason = reasons[part.finishReason.unified] ?? 'other';
    return { type: 'finish', reason, usage: usage(part) };
  }
  if (part.type === 'error') {
    throw part.error;
  }
  return undefined;
}

/**
 * Turns a model of any AI SDK provider or gateway into a Lyen model. Errors of
 * the provider are thrown as they are.
 *
 * @param source - The model, such as `openai("gpt-5")`.
 * @returns The model for an agent.
 *
 * @example
 * ```ts
 * const model = adapt(openai("gpt-5"));
 * ```
 */
export function adapt(source: LanguageModelV4): Model {
  const model: Model = {
    id: `${source.provider}/${source.modelId}`,
    async *stream(req) {
      const { stream } = await source.doStream(options(req));
      for await (const part of stream) {
        const res = convert(part);
        if (res) {
          yield res;
        }
      }
    },
  };
  return model;
}

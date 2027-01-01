import type {
  LanguageModelV4,
  LanguageModelV4Source,
  LanguageModelV4StreamPart,
} from '@ai-sdk/provider';
import { ContextError } from '@lyen/core';
import type { Model, ModelPart, ModelRequest, Reason, Usage } from '@lyen/core';
import { broken, failure, quiet } from '#src/failure';
import { sight } from '#src/files';
import type { Place } from '#src/files';
import { isfull } from '#src/full';
import { vendor } from '#src/hosted';
import { options } from '#src/request';
import { shaped } from '#src/shape';

const reasons: Readonly<Record<string, Reason>> = {
  stop: 'stop',
  length: 'length',
  'content-filter': 'filter',
  'tool-calls': 'calls',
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

function call(part: Part<'tool-call'>, by: string): ModelPart {
  const { toolCallId: id, toolName: name, input, providerMetadata: meta } = part;
  const own = part.providerExecuted === true && { by };
  return { type: 'call', id, name, input: decode(input), ...own, ...(meta && { meta }) };
}

function result(part: Part<'tool-result'>, by: string): ModelPart | undefined {
  const { toolCallId: id, toolName: name, result: data, providerMetadata: meta } = part;
  // The final one follows.
  if (part.preliminary === true) {
    return undefined;
  }
  const failed = part.isError === true;
  return { type: 'result', id, name, data, failed, by, ...(meta && { meta }) };
}

function sourceof(from: LanguageModelV4Source, cited = false): ModelPart {
  const { id, title, providerMetadata: meta } = from;
  const about =
    from.sourceType === 'url'
      ? { url: from.url }
      : { media: from.mediaType, ...(from.filename !== undefined && { name: from.filename }) };
  return {
    type: 'source',
    id,
    ...(title !== undefined && { title }),
    ...about,
    ...(cited && { cited: true as const }),
    ...(meta && { meta }),
  };
}

function file({ mediaType: media, data: from, providerMetadata: meta }: Part<'file'>): ModelPart {
  const more = { media, ...(meta && { meta }) };
  if (from.type === 'url') {
    return { type: 'file', data: from.originalUrl ?? from.url.href, ...more };
  }
  const { data } = from;
  return { type: 'file', data: typeof data === 'string' ? data : data.toBase64(), ...more };
}

// What a model writes. A start or an end only matters if it has data that the
// provider needs back.
function write(part: LanguageModelV4StreamPart): ModelPart | undefined {
  if (part.type === 'text-delta') {
    return piece('text', part.id, part.delta, part.providerMetadata);
  }
  if (part.type === 'reasoning-delta') {
    return piece('reasoning', part.id, part.delta, part.providerMetadata);
  }
  if (part.type === 'text-start' || part.type === 'text-end') {
    return part.providerMetadata && piece('text', part.id, '', part.providerMetadata);
  }
  if (part.type === 'reasoning-start' || part.type === 'reasoning-end') {
    return part.providerMetadata && piece('reasoning', part.id, '', part.providerMetadata);
  }
  return undefined;
}

function convert(part: LanguageModelV4StreamPart, by: string): ModelPart | undefined {
  if (part.type === 'tool-call') {
    return call(part, by);
  }
  if (part.type === 'tool-result') {
    return result(part, by);
  }
  if (part.type === 'source') {
    return sourceof(part);
  }
  if (part.type === 'file') {
    return file(part);
  }
  if (part.type === 'tool-approval-request') {
    throw new Error('A tool of the provider asks for approval. Turn that off in its settings');
  }
  if (part.type === 'finish') {
    const error = broken(part.finishReason);
    if (error) {
      throw error;
    }
    const reason = reasons[part.finishReason.unified] ?? 'other';
    return { type: 'finish', reason, usage: usage(part) };
  }
  if (part.type === 'error') {
    throw failure(part.error);
  }
  return write(part);
}

type Warnings = Part<'stream-start'>['warnings'];

function told(warning: Warnings[number]): { readonly about: string; readonly text: string } {
  if (warning.type === 'deprecated') {
    return { about: warning.setting, text: warning.message };
  }
  return warning.type === 'other'
    ? { about: warning.message, text: warning.message }
    : { about: warning.feature, text: warning.details ?? 'not supported as it was asked for' };
}

// Providers repeat these with every answer, so each one is told once.
function teller(): (warnings: Warnings) => readonly ModelPart[] {
  const known = new Set<string>();
  return (warnings) =>
    warnings.flatMap((warning): readonly ModelPart[] => {
      const { about, text } = told(warning);
      if (known.has(about)) {
        return [];
      }
      known.add(about);
      return [{ type: 'warning', text: about === text ? text : `${about}: ${text}` }];
    });
}

/** Settings of {@link adapt} and of `router`. */
export type AdaptOptions = {
  /**
   * How the model gets pictures and files in the results of tools. By default they are part of the
   * `result` where the provider is known to take them there, and otherwise a `message` after it.
   * Choose `none` for a model that takes no pictures: it then reads that there is one.
   */
  readonly files?: Place;
};

type Teller = ReturnType<typeof teller>;

async function* parts(
  source: LanguageModelV4,
  req: ModelRequest,
  { files, tell }: AdaptOptions & { readonly tell: Teller },
): AsyncGenerator<ModelPart> {
  const from = vendor(source);
  const opts = options(req, from, await sight(source, files));
  const { stream } = await source.doStream(req.format ? shaped(source, opts, req.format) : opts);
  for await (const part of stream) {
    if (part.type === 'stream-start') {
      yield* tell(part.warnings);
    }
    const res = convert(part, from.by);
    if (res) {
      yield res;
    }
    // These have the titles, which the sources that a search looked at can lack.
    for (const cited of part.type === 'text-end' ? (part.citations ?? []) : []) {
      yield sourceof(cited.source, true);
    }
  }
}

/**
 * Turns a model of any AI SDK provider or gateway into a Lyen model. Errors of
 * the provider are thrown as they are, except that a request which is too long
 * throws a `ContextError` with the error of the provider as its `cause`. An
 * answer that broke off throws too, so that it is tried again. What the provider
 * warns about, such as a setting that the model ignores, is logged once.
 *
 * @param source - The model, such as `openai("gpt-6.2-sol")`.
 * @param opts - How it gets files.
 * @returns The model for an agent.
 *
 * @example
 * ```ts
 * const model = adapt(openai("gpt-6.2-sol"));
 * ```
 */
export function adapt(source: LanguageModelV4, opts: AdaptOptions = {}): Model {
  const id = `${source.provider}/${source.modelId}`;
  const tell = teller();
  const model: Model = {
    id,
    async *stream(req) {
      try {
        yield* parts(source, req, { ...opts, tell });
      } catch (error) {
        const calm = quiet(error);
        throw isfull(calm) ? new ContextError(id, { cause: calm }) : calm;
      }
    },
  };
  return model;
}

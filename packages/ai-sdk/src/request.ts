import { isJSONObject, isJSONValue } from '@ai-sdk/provider';
import type {
  JSONSchema7,
  LanguageModelV4CallOptions,
  LanguageModelV4FilePart,
  LanguageModelV4Message,
  LanguageModelV4ToolResultPart,
  SharedV4ProviderOptions,
} from '@ai-sdk/provider';
import type { FileBlock, Message, ModelRequest, ResultBlock } from '@lyen/core';

type Json = Readonly<Record<string, unknown>>;

function isextra(value: unknown): value is SharedV4ProviderOptions {
  return isJSONObject(value) && Object.values(value).every((item) => isJSONObject(item));
}

// Core only makes objects that follow JSON Schema, draft 7.
function isschema(value: Json): value is Json & JSONSchema7 {
  return !Array.isArray(value);
}

function extra(meta: unknown): { providerOptions?: SharedV4ProviderOptions } {
  return isextra(meta) ? { providerOptions: meta } : {};
}

function file({ data, media, name }: FileBlock): LanguageModelV4FilePart {
  return {
    type: 'file',
    mediaType: media,
    data: /^https?:/iu.test(data) ? { type: 'url', url: new URL(data) } : { type: 'data', data },
    ...(name !== undefined && { filename: name }),
  };
}

function output({ data, failed }: ResultBlock): LanguageModelV4ToolResultPart['output'] {
  if (typeof data === 'string') {
    return { type: failed ? 'error-text' : 'text', value: data };
  }
  // The way a database or a log would write it, so that dates become text.
  const text = JSON.stringify(data) ?? 'null';
  const value: unknown = JSON.parse(text);
  return isJSONValue(value)
    ? { type: failed ? 'error-json' : 'json', value }
    : { type: 'text', value: text };
}

type Turn<TRole> = Extract<Message, { role: TRole }>;
type Written<TRole> = Extract<LanguageModelV4Message, { role: TRole }>;

function user({ content }: Turn<'user'>): Written<'user'> {
  if (typeof content === 'string') {
    return { role: 'user', content: [{ type: 'text', text: content }] };
  }
  return {
    role: 'user',
    content: content.map((block) =>
      block.type === 'file' ? file(block) : { type: 'text', text: block.text },
    ),
  };
}

function assistant({ content }: Turn<'assistant'>): Written<'assistant'> {
  return {
    role: 'assistant',
    content: content.map((block) => {
      const more = extra(block.meta);
      if (block.type === 'call') {
        const { id: toolCallId, name: toolName, input } = block;
        return { type: 'tool-call', toolCallId, toolName, input, ...more };
      }
      return { type: block.type, text: block.text, ...more };
    }),
  };
}

function results({ content }: Turn<'tool'>): Written<'tool'> {
  return {
    role: 'tool',
    content: content.map((block) => ({
      type: 'tool-result',
      toolCallId: block.id,
      toolName: block.name,
      output: output(block),
    })),
  };
}

function message(from: Message): LanguageModelV4Message {
  if (from.role === 'system') {
    return { role: 'system', content: from.content };
  }
  if (from.role === 'user') {
    return user(from);
  }
  return from.role === 'assistant' ? assistant(from) : results(from);
}

function schema(value: Json): JSONSchema7 {
  return isschema(value) ? value : {};
}

type Tools = Pick<LanguageModelV4CallOptions, 'tools' | 'toolChoice'>;

function toolbox({ tools, choice }: ModelRequest): Tools {
  // Some providers refuse an empty list, or a choice without tools.
  if (tools.length === 0) {
    return {};
  }
  return {
    tools: tools.map(({ name, description, input }) => ({
      type: 'function',
      name,
      description,
      inputSchema: schema(input),
    })),
    toolChoice:
      typeof choice === 'string' ? { type: choice } : { type: 'tool', toolName: choice.tool },
  };
}

/**
 * Writes a request the way an AI SDK model takes it.
 *
 * @param req - The request of an agent.
 * @returns The options of the call.
 */
export function options(req: ModelRequest): LanguageModelV4CallOptions {
  const { settings, format, signal } = req;
  const { temperature, tokens, stop, seed, reasoning } = settings;
  return {
    prompt: req.messages.map((item) => message(item)),
    abortSignal: signal,
    ...toolbox(req),
    ...(format && { responseFormat: { type: 'json', schema: schema(format) } }),
    ...(temperature !== undefined && { temperature }),
    ...(tokens !== undefined && { maxOutputTokens: tokens }),
    ...(stop && { stopSequences: [...stop] }),
    ...(seed !== undefined && { seed }),
    ...(reasoning && { reasoning }),
    ...extra(settings.extra),
  };
}

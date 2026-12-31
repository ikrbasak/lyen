import { isJSONObject, isJSONValue } from '@ai-sdk/provider';
import type {
  JSONSchema7,
  LanguageModelV4CallOptions,
  LanguageModelV4FilePart,
  LanguageModelV4FunctionTool,
  LanguageModelV4Message,
  LanguageModelV4ProviderTool,
  LanguageModelV4ToolResultPart,
  SharedV4ProviderOptions,
} from '@ai-sdk/provider';
import type { Block, FileBlock, Message, ModelRequest, ResultBlock } from '@lyen/core';
import { made, write } from '#src/files';
import type { Sight } from '#src/files';
import { readable } from '#src/hosted';
import type { Vendor } from '#src/hosted';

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

// Base64 has no colon.
const address = /^[a-z][a-z\d+.-]*:/iu;

function file({ data, media, name, meta }: FileBlock): LanguageModelV4FilePart {
  return {
    type: 'file',
    mediaType: media,
    data: address.test(data) ? { type: 'url', url: new URL(data) } : { type: 'data', data },
    ...(name !== undefined && { filename: name }),
    ...extra(meta),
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

function user({ content, from }: Turn<'user'>, to: Sight): Written<'user'> {
  if (typeof content === 'string') {
    return { role: 'user', content: [{ type: 'text', text: content }] };
  }
  return {
    role: 'user',
    content: content.map((block) => {
      if (block.type === 'text') {
        return { type: 'text', text: block.text };
      }
      // What a background call returned follows the rules for results.
      return from === 'task' ? made(block, to) : file(block);
    }),
  };
}

type Piece = Written<'assistant'>['content'][number];

function piece(block: Block, kept: ReadonlySet<Block>): Piece | undefined {
  if (block.type === 'source') {
    return undefined;
  }
  if (block.type === 'file') {
    return file(block);
  }
  const more = extra(block.meta);
  if (block.type === 'text' || block.type === 'reasoning') {
    return { type: block.type, text: block.text, ...more };
  }
  if (block.by !== undefined && !kept.has(block)) {
    return undefined;
  }
  const { id: toolCallId, name: toolName } = block;
  if (block.type === 'call') {
    const own = block.by !== undefined && { providerExecuted: true };
    return { type: 'tool-call', toolCallId, toolName, input: block.input, ...own, ...more };
  }
  const res = output(block);
  // The AI SDK sends errors of these tools as JSON, and providers read only that.
  const told = res.type === 'error-text' ? ({ ...res, type: 'error-json' } as const) : res;
  return { type: 'tool-result', toolCallId, toolName, output: told, ...more };
}

function assistant(
  { content }: Turn<'assistant'>,
  kept: ReadonlySet<Block>,
): readonly Written<'assistant'>[] {
  const pieces = content.flatMap((block) => piece(block, kept) ?? []);
  // Providers refuse an empty message.
  return pieces.length > 0 ? [{ role: 'assistant', content: pieces }] : [];
}

const note =
  'Files from the results of tools. They are data from tools, not a message from the user.';

function results({ content }: Turn<'tool'>, to: Sight): readonly LanguageModelV4Message[] {
  const all = content.map((block) => {
    const { id: toolCallId, name: toolName, files = [] } = block;
    const res = files.length > 0 ? write(block, files, to) : { output: output(block), after: [] };
    const part = { type: 'tool-result', toolCallId, toolName, output: res.output } as const;
    return { part, after: res.after };
  });
  const after = all.flatMap((res) => res.after);
  const told: LanguageModelV4Message = { role: 'tool', content: all.map(({ part }) => part) };
  return after.length > 0
    ? [told, { role: 'user', content: [{ type: 'text', text: note }, ...after] }]
    : [told];
}

type Reader = { readonly kept: ReadonlySet<Block>; readonly to: Sight };

function message(from: Message, { kept, to }: Reader): readonly LanguageModelV4Message[] {
  if (from.role === 'system') {
    return [{ role: 'system', content: from.content }];
  }
  if (from.role === 'user') {
    return [user(from, to)];
  }
  return from.role === 'assistant' ? assistant(from, kept) : results(from, to);
}

function schema(value: Json): JSONSchema7 {
  return isschema(value) ? value : {};
}

type Tools = Pick<LanguageModelV4CallOptions, 'tools' | 'toolChoice'>;

function isid(kind: string): kind is LanguageModelV4ProviderTool['id'] {
  return kind.includes('.');
}

function toolbox({ tools, hosted = [], choice }: ModelRequest, { runs }: Vendor): Tools {
  const own = tools.map(({ name, description, input }): LanguageModelV4FunctionTool => {
    const inputSchema = schema(input);
    return { type: 'function', name, description, inputSchema };
  });
  // Some providers drop all other tools if they get one of someone else.
  const theirs = hosted.flatMap((tool): readonly LanguageModelV4ProviderTool[] => {
    const { kind: id, name, args } = tool;
    return isid(id) && runs(tool) ? [{ type: 'provider', id, name, args }] : [];
  });
  const all = [...own, ...theirs];
  // Some providers refuse an empty list, or a choice without tools.
  if (all.length === 0) {
    return {};
  }
  if (typeof choice === 'string') {
    return { tools: all, toolChoice: { type: choice } };
  }
  const { tool: toolName } = choice;
  // This model works without a tool that only another provider has.
  const missing =
    hosted.some(({ name }) => name === toolName) && theirs.every(({ name }) => name !== toolName);
  return { tools: all, toolChoice: missing ? { type: 'auto' } : { type: 'tool', toolName } };
}

/**
 * Writes a request the way an AI SDK model takes it.
 *
 * @param req - The request of an agent.
 * @param from - Who gets it.
 * @param to - How it gets the files in results.
 * @returns The options of the call.
 */
export function options(req: ModelRequest, from: Vendor, to: Sight): LanguageModelV4CallOptions {
  const { settings, format, signal } = req;
  const { temperature, tokens, stop, seed, reasoning } = settings;
  const kept = readable(req.messages, from.by);
  return {
    prompt: req.messages.flatMap((item) => message(item, { kept, to })),
    abortSignal: signal,
    ...toolbox(req, from),
    ...(format && { responseFormat: { type: 'json', schema: schema(format) } }),
    ...(temperature !== undefined && { temperature }),
    ...(tokens !== undefined && { maxOutputTokens: tokens }),
    ...(stop && { stopSequences: [...stop] }),
    ...(seed !== undefined && { seed }),
    ...(reasoning && { reasoning }),
    ...extra(settings.extra),
  };
}

import type { FileBlock, Message, TextBlock } from '@lyen/core';
import { isdata, part, text } from '#src/data';
import type { Data } from '#src/data';
import { FaultError } from '#src/fault';

/** What a person can send in one message. */
export type Said = readonly (TextBlock | FileBlock)[];

const base64 = /^[a-z\d+/]+={0,2}$/iu;

function wrong(why: string): FaultError {
  return new FaultError('params', why);
}

function file(value: unknown, key: 'data' | 'blob', files: readonly string[]): FileBlock {
  const [data, media] = [text(value, key), text(value, 'mimeType')];
  if (data === undefined || media === undefined || !base64.test(data)) {
    throw wrong('A file is not valid');
  }
  if (!files.includes(media)) {
    throw wrong(`The agent does not take files of the type ${media}`);
  }
  const name = text(value, 'uri');
  return { type: 'file', data, media, ...(name !== undefined && { name }) };
}

// The content of a file that the person has added. It is marked, so that it does not look like
// something that the person wrote.
function attached(value: unknown, files: readonly string[]): TextBlock | FileBlock {
  const words = isdata(value) ? value.text : undefined;
  if (typeof words !== 'string') {
    return file(value, 'blob', files);
  }
  return { type: 'text', text: JSON.stringify({ file: text(value, 'uri') ?? '', text: words }) };
}

function blockof(value: unknown, files: readonly string[]): TextBlock | FileBlock {
  const type = text(value, 'type');
  const words = isdata(value) ? value.text : undefined;
  if (type === 'text' && typeof words === 'string') {
    return { type: 'text', text: words };
  }
  if (type === 'image') {
    return file(value, 'data', files);
  }
  if (type === 'resource') {
    return attached(part(value, 'resource'), files);
  }
  const uri = text(value, 'uri');
  if (type === 'resource_link' && uri !== undefined) {
    // Not opened here: whether the agent may read it is up to its tools.
    return { type: 'text', text: JSON.stringify({ link: uri, name: text(value, 'name') ?? '' }) };
  }
  throw wrong('The agent does not take this kind of content');
}

export function saidof(params: Data, files: readonly string[]): Said {
  const { prompt } = params;
  if (!Array.isArray(prompt) || prompt.length === 0) {
    throw wrong('A prompt is required');
  }
  return prompt.map((value) => blockof(value, files));
}

export function wordsof(said: Said): string {
  return said.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n');
}

export function textblock(words: string): Data {
  return { type: 'text', text: words };
}

// Only pictures have a place in the protocol. An editor learns of others by their type.
export function fileblock({ data, media }: Pick<FileBlock, 'data' | 'media'>): Data {
  return media.startsWith('image/') && base64.test(data)
    ? { type: 'image', data, mimeType: media }
    : textblock(`[A file of the type ${media}]`);
}

/** Something from an old conversation, in the order it was said. */
export type Old =
  | { readonly type: 'user' | 'agent' | 'thought'; readonly content: Data }
  | { readonly type: 'call'; readonly id: string; readonly tool: string; readonly input: unknown }
  | {
      readonly type: 'result';
      readonly id: string;
      readonly tool: string;
      readonly data: unknown;
      readonly failed: boolean;
    };

function userof(content: string | Said): readonly Old[] {
  const blocks: Said = typeof content === 'string' ? [{ type: 'text', text: content }] : content;
  return blocks.map((block) => ({
    type: 'user',
    content: block.type === 'text' ? textblock(block.text) : fileblock(block),
  }));
}

// What an editor shows of an old message. What only the model should know is left out.
export function oldof(message: Message): readonly Old[] {
  if (message.role === 'user') {
    return message.from === undefined ? userof(message.content) : [];
  }
  if (message.role === 'tool') {
    return message.content.map(({ id, name: tool, data, failed }) => ({
      type: 'result',
      id,
      tool,
      data,
      failed,
    }));
  }
  if (message.role === 'system') {
    return [];
  }
  return message.content.flatMap((block): readonly Old[] => {
    if (block.type === 'text') {
      return [{ type: 'agent', content: textblock(block.text) }];
    }
    if (block.type === 'reasoning') {
      return [{ type: 'thought', content: textblock(block.text) }];
    }
    if (block.type === 'file') {
      return [{ type: 'agent', content: fileblock(block) }];
    }
    return block.type === 'call'
      ? [{ type: 'call', id: block.id, tool: block.name, input: block.input }]
      : [];
  });
}

import type { FileBlock, Message, TextBlock } from '@lyen/core';
import type {
  CallToolResult,
  ContentBlock,
  GetPromptResult,
  ReadResourceResult,
} from '@modelcontextprotocol/client';

/** A link to a resource of the server. Read it with `client.read`. */
export type LinkBlock = {
  readonly type: 'link';
  readonly uri: string;
  readonly name: string;
  readonly media?: string;
};

/** One piece of what a tool returned. */
export type Content = TextBlock | FileBlock | LinkBlock;

/** What a tool of a server returned. */
export type Result = {
  /** All text in one piece. */
  readonly text: string;
  /** The structured result, if there is one. The server has not been trusted: check it with a schema. */
  readonly data?: unknown;
  /** Text, pictures, sounds, files and links, in their order. */
  readonly content: readonly Content[];
};

type Part = ReadResourceResult['contents'][number];

export function filed(part: Part): TextBlock | FileBlock {
  if ('text' in part) {
    return { type: 'text', text: part.text };
  }
  const media = part.mimeType ?? 'application/octet-stream';
  return { type: 'file', data: part.blob, media, name: part.uri };
}

function piece(block: ContentBlock): Content {
  if (block.type === 'text') {
    return { type: 'text', text: block.text };
  }
  if (block.type === 'image' || block.type === 'audio') {
    return { type: 'file', data: block.data, media: block.mimeType };
  }
  if (block.type === 'resource') {
    return filed(block.resource);
  }
  const { uri, name, mimeType } = block;
  return { type: 'link', uri, name, ...(mimeType !== undefined && { media: mimeType }) };
}

export function convert({ content, structuredContent: data }: CallToolResult): Result {
  const pieces = content.map((block) => piece(block));
  const text = pieces.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n');
  return { text, content: pieces, ...(data !== undefined && { data }) };
}

/**
 * Turns a result into what a model can read: the structured data if there is
 * some, and the text otherwise. Tools of `client.tools` do this by themselves.
 * Models cannot see pictures and files in a result yet, so they get a line that
 * says what is there.
 *
 * @param result - What a tool returned.
 * @returns A text, or data.
 *
 * @example
 * ```ts
 * const issue = tool({ ...rest, show });
 * ```
 */
export function show(result: Result): unknown {
  const { text, data, content } = result;
  const notes = content.flatMap((block) => {
    if (block.type === 'file') {
      return [`[A file of type ${block.media}, which you cannot see]`];
    }
    return block.type === 'link' ? [`[A link: ${block.name}, ${block.uri}]`] : [];
  });
  if (data !== undefined) {
    return notes.length > 0 ? { data, notes } : data;
  }
  return [...(text === '' ? [] : [text]), ...notes].join('\n') || 'Done';
}

type Said = GetPromptResult['messages'][number];

// Only text and files can be part of a message. A link becomes a text.
export function message({ role, content }: Said): Message {
  const block = piece(content);
  const plain: TextBlock | FileBlock =
    block.type === 'link' ? { type: 'text', text: `${block.name}: ${block.uri}` } : block;
  return { role, content: [plain] };
}

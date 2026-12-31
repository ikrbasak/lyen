import { attach } from '@lyen/core';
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

// How files of these types begin, as base64. A provider refuses the whole
// request, and each one after it, for a picture that is none.
const starts = new Map([
  ['image/png', /^iVBORw0KGgo/u],
  ['image/jpeg', /^\/9j\//u],
  ['image/gif', /^R0lGOD/u],
  ['image/webp', /^UklGR/u],
  ['application/pdf', /^JVBERi/u],
]);
const base64 = /^[a-z\d+/]+={0,2}$/iu;
// Providers take about 5 MB for each picture. In letters, and in files for each result.
const cfg = { size: 5_000_000, files: 10 } as const;

function visible({ data, media }: FileBlock): boolean {
  return data.length <= cfg.size && starts.get(media)?.test(data) === true && base64.test(data);
}

/**
 * Turns a result into what a model can read: the structured data if there is
 * some, and the text otherwise, with its pictures and PDF files. Tools of
 * `client.tools` do this by themselves. For other files, and for more than 10
 * or larger ones than about 4 MB, the model gets a line that says what is there.
 *
 * @param result - What a tool returned.
 * @returns A text or data, with files if there are any.
 *
 * @example
 * ```ts
 * const issue = tool({ ...rest, show });
 * ```
 */
export function show(result: Result): unknown {
  const { text, data, content } = result;
  const files = content
    .filter((block) => block.type === 'file')
    .filter((block) => visible(block))
    .slice(0, cfg.files);
  const seen = new Set<Content>(files);
  const notes = content.flatMap((block) => {
    if (seen.has(block)) {
      return [];
    }
    if (block.type === 'file') {
      return [`[A file of type ${block.media}, which you cannot see]`];
    }
    return block.type === 'link' ? [`[A link: ${block.name}, ${block.uri}]`] : [];
  });
  const words = [...(text === '' ? [] : [text]), ...notes].join('\n') || 'Done';
  const rich = notes.length > 0 ? { data, notes } : data;
  const plain = data === undefined ? words : rich;
  return files.length > 0 ? attach(plain, files) : plain;
}

type Said = GetPromptResult['messages'][number];

// Only text and files can be part of a message. A link becomes a text.
export function message({ role, content }: Said): Message {
  const block = piece(content);
  const plain: TextBlock | FileBlock =
    block.type === 'link' ? { type: 'text', text: `${block.name}: ${block.uri}` } : block;
  return { role, content: [plain] };
}

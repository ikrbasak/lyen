import { attach } from '@lyen/core';
import type { FileBlock } from '@lyen/core';
import type { Content } from '#src/wire';

/** What an agent of someone else returned. */
export type Result = {
  /** All text in one piece. */
  readonly text: string;
  /** The first data that is not text, if there is any. Not checked: use a schema. */
  readonly data?: unknown;
  /** Texts, files, data and links, in their order. Links are not opened. */
  readonly content: readonly Content[];
  /** The conversation, to go on with it. */
  readonly context?: string;
  /** The id of the task at the agent, if it made one. */
  readonly task?: string;
};

/** What a result is made from. */
type Made = Pick<Result, 'content' | 'context' | 'task'>;

export function textof(content: readonly Content[]): string {
  return content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n');
}

export function dataof(content: readonly Content[]): { readonly data?: unknown } {
  const found = content.find((block) => block.type === 'data');
  return found ? { data: found.data } : {};
}

export function resultof({ content, context, task }: Made): Result {
  return {
    text: textof(content),
    ...dataof(content),
    content,
    ...(context !== undefined && { context }),
    ...(task !== undefined && { task }),
  };
}

// How files of these types begin, as base64. A provider refuses the whole request, and each one
// after it, for a picture that is none.
const starts = new Map([
  ['image/png', /^iVBORw0KGgo/u],
  ['image/jpeg', /^\/9j\//u],
  ['image/gif', /^R0lGOD/u],
  ['image/webp', /^UklGR/u],
  ['application/pdf', /^JVBERi/u],
]);
// For all files of one result, in letters.
const cfg = { size: 5_000_000, files: 10 } as const;

// The files that a provider will take. One that no longer fits does not keep out a smaller one.
function visible(content: readonly Content[]): readonly FileBlock[] {
  const files: FileBlock[] = [];
  let size = 0;
  for (const block of content) {
    if (
      block.type === 'file' &&
      files.length < cfg.files &&
      size + block.data.length <= cfg.size &&
      starts.get(block.media)?.test(block.data) === true
    ) {
      files.push(block);
      size += block.data.length;
    }
  }
  return files;
}

function line(block: Content): string {
  if (block.type === 'text') {
    return block.text;
  }
  if (block.type === 'data') {
    return JSON.stringify(block.data);
  }
  return block.type === 'link'
    ? `[A link: ${block.name ?? 'without a name'}, ${block.uri}]`
    : `[A file of type ${block.media}, which you cannot see]`;
}

/**
 * Turns a result into what a model can read: its texts and data, with its pictures and PDF files.
 * The tool of a client does this by itself. The model sees up to 10 files with about 3.7 MB
 * together, and a line for each other one.
 *
 * @param result - What an agent returned.
 * @returns A text, with files if there are any.
 *
 * @example
 * ```ts
 * const trip = tool({ ...rest, show });
 * ```
 */
export function show(result: Result): unknown {
  const { content } = result;
  const files = visible(content);
  const seen = new Set<Content>(files);
  const lines = content.filter((block) => !seen.has(block)).map((block) => line(block));
  const words = lines.join('\n') || 'Done';
  return files.length > 0 ? attach(words, files) : words;
}

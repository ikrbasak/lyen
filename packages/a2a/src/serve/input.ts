import type { FileBlock, TextBlock } from '@lyen/core';
import { isdata } from '#src/data';
import { FaultError, invalid } from '#src/serve/fault';
import type { Content, Said } from '#src/wire';

// Turns a message into what an agent reads. Addresses of files are refused, because opening them
// would send a request from your network to wherever the caller wants.
export function promptof(
  content: readonly Content[],
  files: readonly string[],
): readonly (TextBlock | FileBlock)[] {
  return content.map((block) => {
    if (block.type === 'text') {
      return block;
    }
    if (block.type === 'data') {
      return { type: 'text', text: JSON.stringify(block.data) };
    }
    if (block.type === 'link') {
      throw new FaultError('media', 'Send the content of a file, not its address');
    }
    if (!files.includes(block.media)) {
      throw new FaultError('media', 'The agent does not take files of this type');
    }
    return block;
  });
}

/** What a tool that needs approval asks. */
export type Approval = {
  readonly name: string;
  readonly description: string;
  readonly input: unknown;
};

export function isapproval(question: unknown): question is Approval {
  return isdata(question) && question.type === 'approval';
}

const yes = new Set(['yes', 'y', 'ok', 'true', 'approve', 'approved']);
const no = new Set(['no', 'n', 'false', 'decline', 'declined', 'reject', 'rejected']);

function decision(words: string, data: unknown): boolean | undefined {
  const value = isdata(data) ? data.approve : data;
  if (typeof value === 'boolean') {
    return value;
  }
  const word = words.trim().toLowerCase().replace(/[.!]$/u, '');
  if (yes.has(word)) {
    return true;
  }
  return no.has(word) ? false : undefined;
}

// Reads the answer to a question from a message. An approval is only given with a clear yes, never
// guessed from a longer text.
export function answerof(question: unknown, { content }: Said): unknown {
  const words = content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n');
  const [first] = content.flatMap((block) => (block.type === 'data' ? [block.data] : []));
  if (!isapproval(question)) {
    return first ?? words;
  }
  const value = decision(words, first);
  if (value === undefined) {
    throw invalid(
      'message.parts',
      'Answer with "yes" or "no", or with the data { "approve": true }',
    );
  }
  return value;
}

// Says what a caller reads about a question.
export function wordsof(question: unknown): string {
  if (isapproval(question)) {
    const { name, description, input } = question;
    return `Allow "${name}"? ${description}\n${JSON.stringify(input)}`;
  }
  if (typeof question === 'string') {
    return question;
  }
  const words = isdata(question) ? (question.text ?? question.message) : undefined;
  return typeof words === 'string' ? words : (JSON.stringify(question) ?? '');
}

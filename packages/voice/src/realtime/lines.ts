import { createHash } from 'node:crypto';
import type { Block, FileBlock, Message, ResultBlock } from '@lyen/core';
import type { Json } from '#src/realtime/wire';

// The server takes ids of up to 32 of these characters.
const cfg = { fine: /^[\w-]{1,32}$/u, size: 24 } as const;

/** Something that the model should know. Two with the same `key` say the same. */
export type Line = { readonly key: string; readonly item: Json };

/** A conversation as the Realtime API takes it. */
export type Script = { readonly instructions: string; readonly lines: readonly Line[] };

// Other providers make longer ids. The same one must always become the same.
function short(id: string): string {
  const hash = createHash('sha256').update(id).digest('hex').slice(0, cfg.size);
  return cfg.fine.test(id) ? id : `c_${hash}`;
}

function saying(role: 'system' | 'user' | 'assistant', text: string): readonly Line[] {
  const type = role === 'assistant' ? 'output_text' : 'input_text';
  const item = { type: 'message', role, content: [{ type, text }] };
  return text === '' ? [] : [{ key: `${role}:${text}`, item }];
}

function noted({ name, media }: FileBlock): string {
  return `[A file that cannot be shown in a call: ${name ?? media}]`;
}

function written(value: unknown): string {
  return typeof value === 'string' ? value : (JSON.stringify(value) ?? 'null');
}

/**
 * Names a call, so that it is found again.
 *
 * @param id - The id of the call.
 * @param name - The tool.
 * @param input - What it is called with.
 * @returns The key of its line.
 */
export function calling(id: string, name: string, input: unknown): string {
  return `call:${short(id)}:${name}:${written(input)}`;
}

function spoken(block: Block): readonly Line[] {
  if (block.type === 'text') {
    return saying('assistant', block.text);
  }
  if (block.type !== 'call' || block.by !== undefined) {
    return [];
  }
  const { id, name, input } = block;
  const item = { type: 'function_call', call_id: short(id), name, arguments: written(input) };
  return [{ key: calling(id, name, input), item }];
}

function returned({ id, data, files = [], failed }: ResultBlock): Line {
  const text = [
    failed ? `Error: ${written(data)}` : written(data),
    ...files.map((file) => noted(file)),
  ].join('\n');
  const item = { type: 'function_call_output', call_id: short(id), output: text };
  return { key: `result:${short(id)}:${text}`, item };
}

function linesof(message: Message): readonly Line[] {
  const { role, content } = message;
  if (role === 'assistant') {
    return content.flatMap((block) => spoken(block));
  }
  if (role === 'tool') {
    return content.map((block) => returned(block));
  }
  if (typeof content === 'string') {
    return saying(role, content);
  }
  const texts = content.map((block) => (block.type === 'text' ? block.text : noted(block)));
  return saying(role, texts.join('\n'));
}

/**
 * Turns messages into what the Realtime API takes.
 *
 * @param messages - The messages.
 * @returns The instructions that they begin with, and the rest.
 */
export function script(messages: readonly Message[]): Script {
  const first = messages.findIndex(({ role }) => role !== 'system');
  const begin = first === -1 ? messages.length : first;
  const rules = messages
    .slice(0, begin)
    .map(({ content }) => (typeof content === 'string' ? content : ''));
  return {
    instructions: rules.join('\n\n'),
    lines: messages.slice(begin).flatMap((message) => linesof(message)),
  };
}

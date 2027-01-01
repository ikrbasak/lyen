import type { FileBlock, TextBlock } from '@lyen/core';
import { isdata, list, text } from '#src/data';
import type { Data } from '#src/data';

/** The version of the protocol that both sides speak. */
export const version = '1.0';
/** The only binding that both sides speak. */
export const binding = 'JSONRPC';
export const known = '/.well-known/agent-card.json';
export const header = 'a2a-version';

/** How a task is doing, in short words. */
export type State =
  | 'submitted'
  | 'working'
  | 'completed'
  | 'failed'
  | 'canceled'
  | 'input'
  | 'rejected'
  | 'auth';

/** What the protocol calls them. */
export const states: Readonly<Record<State, string>> = {
  submitted: 'TASK_STATE_SUBMITTED',
  working: 'TASK_STATE_WORKING',
  completed: 'TASK_STATE_COMPLETED',
  failed: 'TASK_STATE_FAILED',
  canceled: 'TASK_STATE_CANCELED',
  input: 'TASK_STATE_INPUT_REQUIRED',
  rejected: 'TASK_STATE_REJECTED',
  auth: 'TASK_STATE_AUTH_REQUIRED',
};

const names = new Map<unknown, State>([
  [states.submitted, 'submitted'],
  [states.working, 'working'],
  [states.completed, 'completed'],
  [states.failed, 'failed'],
  [states.canceled, 'canceled'],
  [states.input, 'input'],
  [states.rejected, 'rejected'],
  [states.auth, 'auth'],
]);

export function stateof(value: unknown): State | undefined {
  return names.get(value);
}

const ends = new Set<State>(['completed', 'failed', 'canceled', 'rejected']);

// Whether a task is over.
export function isover(state: State): boolean {
  return ends.has(state);
}

/** Error codes of JSON-RPC and of the protocol. */
export const codes = {
  json: -32_700,
  request: -32_600,
  method: -32_601,
  params: -32_602,
  internal: -32_603,
  missing: -32_001,
  final: -32_002,
  push: -32_003,
  unsupported: -32_004,
  media: -32_005,
  version: -32_009,
} as const;

/** Data that is not a text or a file. */
export type DataBlock = { readonly type: 'data'; readonly data: unknown };

/** An address of a file. It is not opened. */
export type LinkBlock = {
  readonly type: 'link';
  readonly uri: string;
  readonly name?: string;
  readonly media?: string;
};

/** One piece of what an agent says or makes. */
export type Content = TextBlock | FileBlock | DataBlock | LinkBlock;

const kinds = ['text', 'raw', 'url', 'data'] as const;
const base64 = /^[\w+/-]*={0,2}$/u;

// Reads one part of a message or an artifact.
export function contentof(value: unknown): Content | undefined {
  if (!isdata(value) || kinds.filter((kind) => value[kind] !== undefined).length !== 1) {
    return undefined;
  }
  const { text: words, raw, url, data } = value;
  const [name, media] = [text(value, 'filename'), text(value, 'mediaType')];
  if (typeof words === 'string') {
    return { type: 'text', text: words };
  }
  if (typeof raw === 'string' && base64.test(raw)) {
    // The protocol allows both alphabets, but providers of models only one.
    const plain = raw.replaceAll('-', '+').replaceAll('_', '/');
    const kind = media ?? 'application/octet-stream';
    return { type: 'file', data: plain, media: kind, ...(name !== undefined && { name }) };
  }
  if (typeof url === 'string' && URL.canParse(url)) {
    return {
      type: 'link',
      uri: url,
      ...(name !== undefined && { name }),
      ...(media !== undefined && { media }),
    };
  }
  return data === undefined ? undefined : { type: 'data', data };
}

function filed({ data, media: mediaType, name }: FileBlock): Data {
  // Base64 has no colon.
  const place = data.includes(':') ? { url: data } : { raw: data };
  return { ...place, mediaType, ...(name !== undefined && { filename: name }) };
}

// Writes a piece of content as the protocol wants it.
export function partof(block: Content): Data {
  if (block.type === 'text') {
    return { text: block.text, mediaType: 'text/plain' };
  }
  if (block.type === 'file') {
    return filed(block);
  }
  if (block.type === 'data') {
    return { data: block.data, mediaType: 'application/json' };
  }
  const { uri: url, name, media } = block;
  return {
    url,
    ...(name !== undefined && { filename: name }),
    ...(media !== undefined && { mediaType: media }),
  };
}

/** A message, once it was checked. */
export type Said = {
  readonly id: string;
  readonly role: 'user' | 'agent';
  readonly task?: string;
  readonly context?: string;
  readonly content: readonly Content[];
};

const roles = new Map<unknown, Said['role']>([
  ['ROLE_USER', 'user'],
  ['ROLE_AGENT', 'agent'],
]);

// All parts, or none if one of them is not valid.
export function contents(value: unknown): readonly Content[] | undefined {
  const parts = list(value, 'parts');
  const read = parts.flatMap((item) => contentof(item) ?? []);
  return parts.length > 0 && read.length === parts.length ? read : undefined;
}

export function saidof(value: unknown): Said | undefined {
  const id = text(value, 'messageId');
  const role = roles.get(isdata(value) ? value.role : undefined);
  const content = contents(value);
  if (id === undefined || !role || !content) {
    return undefined;
  }
  const [task, context] = [text(value, 'taskId'), text(value, 'contextId')];
  return {
    id,
    role,
    content,
    ...(task !== undefined && { task }),
    ...(context !== undefined && { context }),
  };
}

export function messageof({ id, role, task, context, content }: Said): Data {
  return {
    messageId: id,
    role: role === 'user' ? 'ROLE_USER' : 'ROLE_AGENT',
    ...(task !== undefined && { taskId: task }),
    ...(context !== undefined && { contextId: context }),
    parts: content.map((block) => partof(block)),
  };
}

import type { Message } from '#src/agent/message';
import type { Entry } from '#src/service/store';

/** A saved turn. */
export type Kept = {
  readonly key: string;
  readonly messages: readonly Message[];
  /** Where it stands in the conversation, if that is not at its key. */
  readonly place?: string;
};

export function enc(id: string): string {
  return encodeURIComponent(id);
}

export function prefixof(thread: string): string {
  return `thread/${enc(thread)}/`;
}

// The part of a key that says which turn it is, and is the same in every copy.
export function markof(key: string): string {
  return key.replace(/^[^/]*\/[^/]*\//u, '');
}

export function runof(key: string): string {
  return decodeURIComponent(markof(key).split('/')[1] ?? '');
}

export function iskept(value: unknown): value is Pick<Kept, 'messages'> {
  return typeof value === 'object' && value !== null && 'messages' in value;
}

export function turns(entries: readonly Entry[]): readonly Kept[] {
  return entries.flatMap(({ key, value }) =>
    iskept(value) ? [{ key, messages: value.messages }] : [],
  );
}

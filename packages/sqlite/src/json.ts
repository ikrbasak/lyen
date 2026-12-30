import type { SQLOutputValue } from 'node:sqlite';

// JSON has no `undefined`, so it is kept as an empty text.
export function write(value: unknown): string {
  const text: string | undefined = JSON.stringify(value);
  return text ?? '';
}

export function read(text: SQLOutputValue | undefined): unknown {
  return typeof text === 'string' && text !== '' ? JSON.parse(text) : undefined;
}

import type { Vector } from '@lyen/core';
import { read } from '#src/json';

function isdata(value: unknown): value is Vector['data'] {
  return typeof value === 'object' && value !== null;
}

export function values(text: unknown): Vector['data'] {
  const data = read(text);
  return isdata(data) ? data : {};
}

export function quote(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

// Postgres takes an id once per write. Sorted, two writes cannot block each other.
export function unique<TItem extends { readonly id: string }>(
  items: readonly TItem[],
): readonly TItem[] {
  const all = [...new Map(items.map((item) => [item.id, item])).values()];
  return all.toSorted((left, right) => (left.id < right.id ? -1 : 1));
}

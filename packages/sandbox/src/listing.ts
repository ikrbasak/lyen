import type { Item, Listing } from '#src/sandbox';

function order(one: Item, other: Item): number {
  return one.path < other.path ? -1 : 1;
}

export function listing(path: string, items: readonly Item[], max: number): Listing {
  const sorted = items.toSorted((one, other) => order(one, other));
  return { path: path === '' ? '.' : path, items: sorted.slice(0, max), more: items.length > max };
}

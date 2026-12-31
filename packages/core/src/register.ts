import type { Bag } from '#src/tool/exec';
import type { Part } from '#src/tool/tool';
import type { Tools } from '#src/tool/tools';

function visit(parts: readonly Part[], seen: Map<string, Part>): void {
  for (const part of parts) {
    const { id } = part;
    const old = seen.get(id);
    if (old && old !== part) {
      throw new Error(`Two different things have the id "${id}"`);
    }
    if (!old) {
      seen.set(id, part);
      visit(part.parts ?? [], seen);
    }
  }
}

// Two things with one id could not be told apart in logs and traces.
export function unique(parts: readonly Part[]): void {
  visit(parts, new Map());
}

// Everything that can be run, by name.
export function register(groups: readonly (Tools<Bag> | undefined)[]): Tools<Bag> {
  const all = groups.flatMap((group) => Object.entries(group ?? {}));
  const res = Object.fromEntries(all);
  if (Object.keys(res).length < all.length) {
    throw new Error('Two entries of `start` have the same name');
  }
  unique(Object.values(res));
  return res;
}

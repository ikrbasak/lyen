// How much a word counts by where it is, how much a word counts that only
// begins the same, and how long the shared beginning must be.
const cfg = { key: 3, name: 2, description: 1, near: 0.5, stem: 4 } as const;

// These say nothing about what a tool does.
const empty = new Set(
  'a an and are as at be by can for from i in is it me my of on or that the there this to with'.split(
    ' ',
  ),
);

/** What is known about a tool to search for. */
export type Listed = {
  readonly key: string;
  readonly name: string;
  readonly description: string;
};

/** Returns the keys of the best matches, the best first. */
export type Lookup = (query: string, top: number) => readonly string[];

// Also takes apart `refundOrder`, `refund_order` and `HTTPServer`.
function split(text: string): readonly string[] {
  const words = text
    .replaceAll(/(?<=[\p{Ll}\p{N}])(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/gu, ' ')
    .normalize('NFKD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu);
  return (words ?? []).filter((word) => !empty.has(word));
}

// So that `refunds` and `refunding` find `refund`, without rules for one language.
function closeness(left: string, right: string): number {
  if (left === right) {
    return 1;
  }
  const [short, long] = left.length < right.length ? [left, right] : [right, left];
  return short.length >= cfg.stem && long.startsWith(short) ? cfg.near : 0;
}

/**
 * Prepares a search by words. A word counts more if few tools have it, and if
 * it is in the key or name of a tool.
 *
 * @param tools - What to search.
 * @returns The search.
 */
export function lookup(tools: readonly Listed[]): Lookup {
  // Per word, the places of the tools that have it, and how much it counts there.
  const index = new Map<string, Map<number, number>>();
  for (const [at, tool] of tools.entries()) {
    for (const field of ['key', 'name', 'description'] as const) {
      for (const word of split(tool[field])) {
        const places = index.get(word) ?? new Map<number, number>();
        places.set(at, (places.get(at) ?? 0) + cfg[field]);
        index.set(word, places);
      }
    }
  }

  // How well each tool fits one word: only its best match counts.
  function match(word: string): ReadonlyMap<number, number> {
    const best = new Map<number, number>();
    for (const [other, places] of index) {
      const close = closeness(word, other);
      const rare = close === 0 ? 0 : close * Math.log(1 + tools.length / places.size);
      for (const [at, weight] of close === 0 ? [] : places) {
        best.set(at, Math.max(best.get(at) ?? 0, (rare * weight) / (weight + 1)));
      }
    }
    return best;
  }

  return (query, top) => {
    const total = new Map<number, number>();
    for (const word of new Set(split(query))) {
      for (const [at, score] of match(word)) {
        total.set(at, (total.get(at) ?? 0) + score);
      }
    }
    return [...total]
      .toSorted(([one, left], [two, right]) => right - left || one - two)
      .slice(0, top)
      .flatMap(([at]) => tools[at]?.key ?? []);
  };
}

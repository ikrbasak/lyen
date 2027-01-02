import type { Scorer } from '#src/scorer';

/** The documents that a search should find, and what it found, best first. */
export type SearchSample = {
  /** The ids of the right documents. */
  readonly docs: readonly string[];
  /** The hits. Those of `createSearch` of `@lyen/rag` fit. */
  readonly data: readonly { readonly doc: string }[];
};

/**
 * How many of the right documents a search found. Several pieces of one
 * document count once.
 *
 * @returns A scorer with the id `found`, for cases that have `docs`.
 *
 * @example
 * ```ts
 * const cases = [{ input: "How long do refunds take?", docs: ["refunds"] }];
 * ```
 */
export function found(): Scorer<SearchSample, 'found'> {
  const scorer: Scorer<SearchSample, 'found'> = {
    id: 'found',
    name: 'Found',
    description: 'Found the right documents',
    score: ({ docs, data }) => {
      const hits = new Set(data.map(({ doc }) => doc));
      const right = [...new Set(docs)];
      const missing = right.filter((doc) => !hits.has(doc));
      return missing.length === 0
        ? { score: 1 }
        : {
            score: 1 - missing.length / right.length,
            reason: `Missing: ${missing.join(', ')}`,
          };
    },
  };
  return scorer;
}

/**
 * Whether the right documents come before the others, as the average
 * precision. It is 1 if all of them were found and come first. Each wrong one
 * before a right one lowers it, and so does each that is missing. What comes
 * after the last right one changes nothing.
 *
 * @returns A scorer with the id `ranked`, for cases that have `docs`.
 *
 * @example
 * ```ts
 * const report = await evaluate({ ...about, cases, run, scorers: [found(), ranked()] });
 * ```
 */
export function ranked(): Scorer<SearchSample, 'ranked'> {
  const scorer: Scorer<SearchSample, 'ranked'> = {
    id: 'ranked',
    name: 'Ranked',
    description: 'The right documents come first',
    score: ({ docs, data }) => {
      const hits = [...new Set(data.map(({ doc }) => doc))];
      const right = new Set(docs);
      if (right.size === 0) {
        return hits.length === 0;
      }
      let [seen, sum] = [0, 0];
      for (const [at, doc] of hits.entries()) {
        if (right.has(doc)) {
          seen += 1;
          sum += seen / (at + 1);
        }
      }
      return { score: sum / right.size, reason: `Order: ${hits.join(', ')}` };
    },
  };
  return scorer;
}

import { fits } from '#src/service/vectors';
import type { Match, Vector } from '#src/service/vectors';
import { words } from '#src/service/words';

/** A text to find by its words. */
export type Text = {
  readonly id: string;
  /** Only its words are kept. Put what you want back with a match in `data`. */
  readonly text: string;
  /** Plain values to filter by, and to get back with a match. */
  readonly data: Vector['data'];
};

/** What to look for in {@link Keywords}. */
export type KeywordQuery = {
  /** Plain text. It has no operators, so what people type can be passed as it is. */
  readonly text: string;
  /** The most matches to return. */
  readonly top: number;
  /** Only texts whose data has all of these values. */
  readonly where?: Vector['data'];
};

/**
 * Finds texts by their words, such as names and product codes. An adapter
 * package provides one for a real database, and cuts texts with `words`.
 *
 * @example
 * ```ts
 * const docs = createSearch({ keywords: createKeywords() });
 * ```
 */
export type Keywords = {
  /** Adds texts, replacing those with the same id. */
  set(items: readonly Text[]): Promise<void>;
  /**
   * Returns the texts with at least one of the words, the best first. Rare words
   * and words that are repeated in a text count more. The scores are above 0 and
   * can only be compared within one call.
   */
  find(query: KeywordQuery): Promise<readonly Match[]>;
  /** Removes every text whose data has all of these values. */
  delete(where: Vector['data']): Promise<void>;
  /** Rejects if they cannot be reached. */
  check?(): Promise<void>;
};

// The usual settings of BM25: how fast repeats stop to count, and how much the length does.
const cfg = { repeat: 1.2, length: 0.75, smooth: 0.5 } as const;

type Item = {
  readonly data: Vector['data'];
  readonly counts: ReadonlyMap<string, number>;
  readonly size: number;
};

function count(list: readonly string[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const word of list) {
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return counts;
}

// Returns the BM25 score of an item for these words.
function scorer(wanted: readonly string[], items: readonly Item[]): (item: Item) => number {
  const mean = items.reduce((sum, { size }) => sum + size, 0) / items.length;
  const weights = wanted.map((word) => {
    const having = items.filter(({ counts }) => counts.has(word)).length;
    return {
      word,
      weight: Math.log(1 + (items.length - having + cfg.smooth) / (having + cfg.smooth)),
    };
  });
  return ({ counts, size }) => {
    const long = cfg.repeat * (1 - cfg.length + (cfg.length * size) / mean);
    let score = 0;
    for (const { word, weight } of weights) {
      const times = counts.get(word) ?? 0;
      score += (weight * times * (cfg.repeat + 1)) / (times + long);
    }
    return score;
  };
}

/**
 * Creates keywords that live in memory and are lost when the process ends. It
 * looks at every text, which is fine for some ten thousand.
 *
 * @returns An empty set of keywords.
 *
 * @example
 * ```ts
 * const keywords = createKeywords();
 * ```
 */
export function createKeywords(): Keywords {
  const items = new Map<string, Item>();
  const keywords: Keywords = {
    set: async (list) => {
      for (const { id, text, data } of list) {
        const all = words(text);
        items.set(id, { data: { ...data }, counts: count(all), size: all.length });
      }
    },
    find: async ({ text, top, where = {} }) => {
      const wanted = [...new Set(words(text))];
      const score = scorer(wanted, [...items.values()]);
      return [...items]
        .filter(
          ([, { counts, data }]) => wanted.some((word) => counts.has(word)) && fits(data, where),
        )
        .map(([id, item]) => ({ id, data: item.data, score: score(item) }))
        .toSorted((left, right) => right.score - left.score)
        .slice(0, top);
    },
    delete: async (where) => {
      for (const [id, { data }] of items) {
        if (fits(data, where)) {
          items.delete(id);
        }
      }
    },
  };
  return keywords;
}

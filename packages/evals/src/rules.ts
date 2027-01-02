import { isDeepStrictEqual } from 'node:util';
import type { Embedder } from '@lyen/core';
import { textof } from '#src/scorer';
import type { Scorer } from '#src/scorer';

type Known = { readonly expected: unknown; readonly data: unknown };
type Texts = { readonly expected: string | readonly string[]; readonly data: unknown };

/**
 * Whether the result is exactly what was expected.
 *
 * @returns A scorer with the id `equal`.
 *
 * @example
 * ```ts
 * const report = await evaluate({ id: "sums", cases, run, scorers: [equal()] });
 * ```
 */
export function equal(): Scorer<Known, 'equal'> {
  return {
    id: 'equal',
    name: 'Equal',
    description: 'Is exactly what was expected',
    score: ({ expected, data }) => isDeepStrictEqual(data, expected),
  };
}

/**
 * How many of the expected texts are in the answer. Upper and lower case count
 * as the same.
 *
 * @returns A scorer with the id `includes`.
 *
 * @example
 * ```ts
 * const cases = [{ input: "The colors of the French flag?", expected: ["blue", "white", "red"] }];
 * ```
 */
export function includes(): Scorer<Texts, 'includes'> {
  const scorer: Scorer<Texts, 'includes'> = {
    id: 'includes',
    name: 'Includes',
    description: 'Has the expected texts',
    score: ({ expected, data }) => {
      const text = textof(data).toLowerCase();
      const all = typeof expected === 'string' ? [expected] : expected;
      const missing = all.filter((item) => !text.includes(item.toLowerCase()));
      const score = all.length === 0 ? 1 : 1 - missing.length / all.length;
      return missing.length === 0 ? { score } : { score, reason: `Missing: ${missing.join(', ')}` };
    },
  };
  return scorer;
}

/**
 * Whether the answer has a text of some form, such as the number of an order.
 *
 * @param pattern - The form.
 * @returns A scorer with the id `matches`.
 *
 * @example
 * ```ts
 * const scorers = [matches(/\bORD-\d{6}\b/u)];
 * ```
 */
export function matches(pattern: RegExp): Scorer<{ readonly data: unknown }, 'matches'> {
  return {
    id: 'matches',
    name: 'Matches',
    description: `Has a text of the form ${String(pattern)}`,
    // Unlike `test`, this does not go on from the last match of a global pattern.
    score: ({ data }) => textof(data).search(pattern) !== -1,
  };
}

// How many letters must change to turn one text into the other.
function distance(left: string, right: string): number {
  let row = Array.from({ length: right.length + 1 }, (_item, at) => at);
  for (let at = 0; at < left.length; at += 1) {
    const next = [at + 1];
    for (let to = 1; to <= right.length; to += 1) {
      const swap = (row[to - 1] ?? 0) + (right[to - 1] === left[at] ? 0 : 1);
      next.push(Math.min(swap, (row[to] ?? 0) + 1, (next[to - 1] ?? 0) + 1));
    }
    row = next;
  }
  return row.at(-1) ?? 0;
}

/**
 * How close the answer is to the expected text, letter by letter.
 *
 * @returns A scorer with the id `similar`.
 *
 * @example
 * ```ts
 * const report = await evaluate({ id: "names", cases, run, scorers: [similar()] });
 * ```
 */
export function similar(): Scorer<{ expected: string; data: unknown }, 'similar'> {
  const scorer: Scorer<{ expected: string; data: unknown }, 'similar'> = {
    id: 'similar',
    name: 'Similar',
    description: 'Is close to the expected text, letter by letter',
    score: ({ expected, data }) => {
      const text = textof(data);
      const size = Math.max(text.length, expected.length);
      return size === 0 ? 1 : 1 - distance(text, expected) / size;
    },
  };
  return scorer;
}

/**
 * How close the answer is to the expected text in meaning.
 *
 * @param embedder - Turns both into vectors.
 * @returns A scorer with the id `close`.
 *
 * @example
 * ```ts
 * const report = await evaluate({ id: "summaries", cases, run, scorers: [close(small)] });
 * ```
 */
export function close(embedder: Embedder): Scorer<{ expected: string; data: unknown }, 'close'> {
  const scorer: Scorer<{ expected: string; data: unknown }, 'close'> = {
    id: 'close',
    name: 'Close',
    description: 'Is close to the expected text in meaning',
    score: async ({ expected, data, signal }) => {
      const [left = [], right = []] = await embedder.embed([textof(data), expected], signal);
      const dot = left.reduce((sum, value, at) => sum + value * (right[at] ?? 0), 0);
      const size = Math.hypot(...left) * Math.hypot(...right);
      return size === 0 ? 0 : Math.min(Math.max(dot / size, 0), 1);
    },
  };
  return scorer;
}

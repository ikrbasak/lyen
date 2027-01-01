// Databases limit how long a word can be.
const start = /^.{1,100}/su;

// These are written without spaces between words.
const dense =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

// Accents are optional when people type in these scripts. In others they are letters.
const accents = /(?<=[\p{Script=Latin}\p{Script=Greek}])[\u{300}-\u{36F}]+/gu;

// Made once it is needed, because it takes longer than all else when the package is loaded.
const now: { segmenter?: Intl.Segmenter } = {};

function cut(run: string): readonly string[] {
  if (!dense.test(run)) {
    return [run];
  }
  now.segmenter ??= new Intl.Segmenter('en', { granularity: 'word' });
  return Array.from(now.segmenter.segment(run), ({ segment }) => segment);
}

/**
 * Cuts a text into the words that keyword search compares, for adapters that
 * implement `Keywords`. Words are lower case, without the accents of Latin and
 * Greek letters, and have only letters, marks and digits, so none can be syntax
 * in a query. `AB-1234` is two words. It does not know word forms: `cats` is
 * not `cat`.
 *
 * @param text - Any text.
 * @returns The words in order, with repeats.
 *
 * @example
 * ```ts
 * words("Café AB-1234"); // ["cafe", "ab", "1234"]
 * ```
 */
export function words(text: string): readonly string[] {
  const plain = text.normalize('NFKD').toLowerCase().replaceAll(accents, '').normalize('NFC');
  const runs = plain.match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
  return runs.flatMap((run) => cut(run)).map((word) => start.exec(word)?.[0] ?? word);
}

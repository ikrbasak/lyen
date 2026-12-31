// Databases limit how long a word can be.
const start = /^.{1,100}/su;

// These are written without spaces between words.
const dense =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

// Accents are optional when people type in these scripts. In others they are letters.
const accents = /(?<=[\p{Script=Latin}\p{Script=Greek}])[\u{300}-\u{36F}]+/gu;

const segmenter = new Intl.Segmenter('en', { granularity: 'word' });

function cut(run: string): readonly string[] {
  return dense.test(run) ? Array.from(segmenter.segment(run), ({ segment }) => segment) : [run];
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

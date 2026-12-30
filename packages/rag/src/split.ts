const cfg = { size: 1200, overlap: 150 } as const;

/** How {@link split} cuts a text. */
export type SplitOptions = {
  /** The most characters in a piece. 1200 by default. */
  readonly size?: number;
  /** How many characters a piece may repeat from the one before it, so that nothing loses its context. 150 by default. */
  readonly overlap?: number;
  /** Cuts Markdown at its headings, and begins each piece with the headings above it. */
  readonly markdown?: boolean;
};

// From the best place to cut to the worst.
const cuts = [/(?<=\n\s*\n)/u, /(?<=\n)/u, /(?<=[.!?。！？]\s)/u, /(?<=\s)/u] as const;

// Whole letters, as people see them, so that none is cut in half.
function letters(text: string): readonly string[] {
  return Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment);
}

// Cuts only as finely as needed for every part to fit.
function parts(text: string, size: number, level = 0): readonly string[] {
  if (text.length <= size) {
    return [text];
  }
  const cut = cuts[level];
  return cut ? text.split(cut).flatMap((part) => parts(part, size, level + 1)) : letters(text);
}

// Puts small parts together, and begins each piece with the end of the last one.
function merge(list: readonly string[], size: number, overlap: number): readonly string[] {
  const pieces: string[] = [];
  const now: string[] = [];
  let length = 0;
  for (const part of list) {
    if (length + part.length > size && now.length > 0) {
      pieces.push(now.join(''));
      while (now.length > 0 && (length > overlap || length + part.length > size)) {
        length -= now.shift()?.length ?? 0;
      }
    }
    now.push(part);
    length += part.length;
  }
  return [...pieces, now.join('')].map((piece) => piece.trim()).filter((piece) => piece !== '');
}

type Section = { readonly path: readonly string[]; readonly text: string };

function sections(text: string): readonly Section[] {
  const res: { path: readonly string[]; lines: string[] }[] = [{ path: [], lines: [] }];
  const path: string[] = [];
  let fence = '';
  for (const line of text.split(/(?<=\n)/u)) {
    const mark = /^ {0,3}(?<mark>```|~~~)/u.exec(line)?.groups?.mark ?? '';
    // A line that starts with # inside a code block is not a heading.
    const heading =
      fence === '' ? /^(?<level>#{1,6})\s+(?<title>.+)/u.exec(line)?.groups : undefined;
    if (mark !== '' && (fence === '' || fence === mark)) {
      fence = fence === '' ? mark : '';
    }
    if (heading) {
      path.length = Math.min(path.length, (heading.level ?? '').length - 1);
      path.push((heading.title ?? '').trim());
      res.push({ path: [...path], lines: [] });
    } else {
      res.at(-1)?.lines.push(line);
    }
  }
  return res.map(({ path: above, lines }) => ({ path: above, text: lines.join('') }));
}

/**
 * Cuts a text into pieces that are small enough to search. It cuts between
 * paragraphs if it can, then between lines, sentences and words. Throws if
 * `overlap` is not smaller than `size`.
 *
 * @param text - Plain text or Markdown.
 * @param opts - The size of the pieces.
 * @returns The pieces in order, without empty ones.
 *
 * @example
 * ```ts
 * const pieces = split(await readFile("guide.md", "utf8"), { markdown: true });
 * ```
 */
export function split(text: string, opts: SplitOptions = {}): readonly string[] {
  const {
    size = cfg.size,
    overlap = Math.min(cfg.overlap, Math.floor((size / cfg.size) * cfg.overlap)),
  } = opts;
  if (size < 1 || overlap < 0 || overlap >= size) {
    throw new Error('`overlap` must be smaller than `size`');
  }
  if (opts.markdown !== true) {
    return merge(parts(text, size), size, overlap);
  }
  return sections(text).flatMap(({ path, text: body }) => {
    const pieces = merge(parts(body, size), size, overlap);
    return pieces.map((piece) => (path.length > 0 ? `${path.join(' > ')}\n\n${piece}` : piece));
  });
}

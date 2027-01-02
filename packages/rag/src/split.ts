// The names of the columns and the line below them are the head of a table.
const cfg = { size: 1200, overlap: 150, head: 2 } as const;

/** How {@link split} cuts a text. */
export type SplitOptions = {
  /** The most characters in a piece. 1200 by default. */
  readonly size?: number;
  /** How many characters a piece may repeat from the one before it, so that nothing loses its context. 150 by default. */
  readonly overlap?: number;
  /** Cuts Markdown at its headings, and begins each piece with the headings above it. Each piece of a long table begins with its column names. */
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

// The sign that begins or ends code, if the line is one.
function fenced(line: string): string {
  return /^ {0,3}(?<mark>```|~~~)/u.exec(line)?.groups?.mark ?? '';
}

type Block = { readonly head: string; readonly text: string };

// The rows of the table that begins at a line, or only that line.
function table(lines: readonly string[], from: number): readonly string[] {
  let end = from + 1;
  if (/^\|(?:[ \t]*:?-+:?[ \t]*\|)+\s*$/u.test(lines[end] ?? '')) {
    while (lines[from]?.startsWith('|') === true && lines[end]?.startsWith('|') === true) {
      end += 1;
    }
  }
  return lines.slice(from, end);
}

// Takes long tables out of a text, each with the names of its columns. A table that fits stays, and
// so does one whose names would take most of a piece.
function blocks(text: string, size: number): readonly Block[] {
  const lines = text.split(/(?<=\n)/u);
  const res: Block[] = [];
  let rest: string[] = [];
  let fence = '';
  for (let at = 0; at < lines.length;) {
    const line = lines[at] ?? '';
    const mark = fenced(line);
    if (mark !== '' && (fence === '' || fence === mark)) {
      fence = fence === '' ? mark : '';
    }
    const rows = fence === '' ? table(lines, at) : [line];
    const head = rows.slice(0, cfg.head).join('');
    if (rows.length > cfg.head && rows.join('').length > size && head.length * cfg.head < size) {
      res.push({ head: '', text: rest.join('') }, { head, text: rows.slice(cfg.head).join('') });
      rest = [];
    } else {
      rest.push(...rows);
    }
    at += rows.length;
  }
  return [...res, { head: '', text: rest.join('') }];
}

type Section = { readonly path: readonly string[]; readonly text: string };

function sections(text: string): readonly Section[] {
  const res: { path: readonly string[]; lines: string[] }[] = [{ path: [], lines: [] }];
  const path: string[] = [];
  let fence = '';
  for (const line of text.split(/(?<=\n)/u)) {
    const mark = fenced(line);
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
    const pieces = blocks(body, size).flatMap(({ head, text: block }) => {
      const room = size - head.length;
      // Whole rows say enough without the ones before them.
      const cut = merge(parts(block, room), room, head === '' ? overlap : 0);
      return cut.map((piece) => head + piece);
    });
    return pieces.map((piece) => (path.length > 0 ? `${path.join(' > ')}\n\n${piece}` : piece));
  });
}

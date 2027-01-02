import { clean, plain } from '#src/clean';
import type { Item } from '#src/unpdf';

// Sizes are in heights of the text.
const cfg = {
  // Lines that are further apart than this are two paragraphs.
  gap: 1.7,
  // Text on one line that is this far apart belongs to two cells.
  cell: 1.5,
  // How far two texts on one line can be up or down.
  slip: 0.3,
  // Two columns have at least so many lines next to each other, with so many words in each.
  column: { rows: 4, words: 4 },
  half: 0.5,
} as const;

/** Text without a large gap. */
type Cell = { text: string; readonly from: number; to: number };

type Row = { readonly cells: readonly Cell[]; readonly place: number; readonly size: number };

/** What is empty between two cells. */
type Gutter = { readonly from: number; readonly to: number };

type Open = { cells: Cell[]; place: number; size: number; ended: boolean };

function put(row: Open, { str, x: from, width, fontSize }: Item): void {
  const last = row.cells.at(-1);
  if (str.trim() === '') {
    if (last) {
      last.text += str;
    }
    return;
  }
  if (last && from - last.to <= Math.max(fontSize, row.size) * cfg.cell) {
    last.text += str;
    last.to = Math.max(last.to, from + width);
  } else {
    row.cells.push({ text: str, from, to: from + width });
  }
  row.size = Math.max(row.size, fontSize);
}

// Whether a text goes on in the line, although the file has ended it.
function follows({ cells, place, size }: Open, { x: from, y: height }: Item): boolean {
  const last = cells.at(-1);
  return last !== undefined && Math.abs(place - height) <= size * cfg.slip && from >= last.to;
}

function rowsof(items: readonly Item[]): readonly Row[] {
  const rows: Open[] = [];
  for (const item of items) {
    const last = rows.at(-1);
    const empty = item.str.trim() === '';
    if (last && (empty || !last.ended || follows(last, item))) {
      put(last, item);
      last.ended = item.hasEOL || (last.ended && empty);
    } else if (!empty) {
      const row = { cells: [], place: item.y, size: 0, ended: item.hasEOL };
      put(row, item);
      rows.push(row);
    }
  }
  return rows;
}

// What stays empty if a row comes below the others. Nothing if its text is in the way.
function narrow({ cells, size }: Row, { from, to }: Gutter): Gutter | undefined {
  const middle = (from + to) * cfg.half;
  const left = cells.findLast((cell) => cell.from < middle);
  const right = cells.find((cell) => cell.from >= middle);
  const rest = { from: Math.max(from, left?.to ?? from), to: Math.min(to, right?.from ?? to) };
  return rest.to - rest.from >= size ? rest : undefined;
}

type Split = { readonly gutter: Gutter; readonly end: number };

// How far down the gap between two cells of a row goes.
function down(rows: readonly Row[], at: number, first: Gutter): Split {
  let gutter = first;
  for (let end = at; ; end += 1) {
    const row = rows[end];
    const next = row && narrow(row, gutter);
    if (!next) {
      return { gutter, end };
    }
    gutter = next;
  }
}

function median(counts: readonly number[]): number {
  return counts.toSorted((one, two) => one - two)[Math.floor(counts.length * cfg.half)] ?? 0;
}

function words(cells: readonly Cell[]): number {
  return cells.reduce((sum, { text }) => sum + text.trim().split(/\s+/u).length, 0);
}

type Halves = readonly [left: readonly Row[], right: readonly Row[]];

// The rows on both sides of a gap, if they are columns of text and no table.
function halves(rows: readonly Row[], { from }: Gutter): Halves | undefined {
  const left = rows.map((row) => ({ ...row, cells: row.cells.filter((cell) => cell.to <= from) }));
  const right = rows.map((row) => ({ ...row, cells: row.cells.filter((cell) => cell.to > from) }));
  const both = left.flatMap(({ cells }, at) => {
    const other = right[at]?.cells ?? [];
    return cells.length > 0 && other.length > 0 ? [[words(cells), words(other)] as const] : [];
  });
  const { rows: least, words: most } = cfg.column;
  const full = ([0, 1] as const).every((side) => median(both.map((row) => row[side])) >= most);
  return both.length >= least && full
    ? [left.filter(({ cells }) => cells.length > 0), right.filter(({ cells }) => cells.length > 0)]
    : undefined;
}

function gutters({ cells }: Row): readonly Gutter[] {
  return cells.slice(1).map(({ from: to }, at) => ({ from: cells[at]?.to ?? to, to }));
}

// Puts columns that the file draws line by line one after the other.
function ordered(rows: readonly Row[]): readonly Row[] {
  const res: Row[] = [];
  for (let at = 0; at < rows.length;) {
    const row = rows[at];
    const splits = row ? gutters(row).map((gutter) => down(rows, at, gutter)) : [];
    const found = splits
      .map(({ gutter, end }) => ({ end, sides: halves(rows.slice(at, end), gutter) }))
      .find(({ sides }) => sides !== undefined);
    if (found?.sides) {
      const [left, right] = found.sides;
      res.push(...ordered(left), ...ordered(right));
      at = found.end;
    } else {
      // All rows of a table are done with, so that a long one is not looked at again for each.
      const end = Math.max(at + 1, ...splits.map((split) => split.end));
      res.push(...rows.slice(at, end));
      at = end;
    }
  }
  return res;
}

/**
 * Turns what a page draws into text. It keeps the order of the file, except for two or more columns
 * that are drawn line by line. The cells of a table have a tab between them.
 *
 * @param items - The texts of a page.
 * @returns Its text.
 */
export function layout(items: readonly Item[]): string {
  let text = '';
  let last = { size: 0, place: 0 };
  for (const { cells, place, size } of ordered(rowsof(items))) {
    const gap = Math.max(size, last.size) * cfg.gap;
    text += text !== '' && Math.abs(last.place - place) > gap ? '\n' : '';
    text += `${cells.map((cell) => cell.text.trim().replaceAll(/\s+/gu, ' ')).join('\t')}\n`;
    last = { size, place };
  }
  return plain(clean(text)).trim();
}

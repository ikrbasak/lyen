import { SandboxError } from '#src/error';
import type { Sandbox } from '#src/sandbox';
import type { Reading } from '#src/tools/input';

const cfg = {
  /** How much of a long text is its start. The end says more, for example about errors. */
  start: 0.25,
} as const;

// Leaves out the middle of a long text.
export function cut(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  const start = Math.floor(max * cfg.start);
  const end = text.length - (max - start);
  const note = `\n[${end - start} characters left out]\n`;
  return `${text.slice(0, start).toWellFormed()}${note}${text.slice(end).toWellFormed()}`;
}

/** A part of a file. */
export type Part = {
  readonly path: string;
  readonly text: string;
  /** Which lines it has. */
  readonly from: number;
  readonly to: number;
  /** How many lines the file has. */
  readonly lines: number;
  /** Where the next part starts, if there is one. */
  readonly next?: { readonly line: number; readonly column: number };
};

// Where each line starts.
function starts(text: string): readonly number[] {
  const res = [0];
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) {
    if (at + 1 < text.length) {
      res.push(at + 1);
    }
  }
  return res;
}

// Takes whole lines from a text, or a piece of a line that is too long.
export function part(text: string, { path, line, column }: Reading, max: number): Part {
  const all = starts(text);
  const start = all[line - 1];
  if (start === undefined) {
    throw new SandboxError('missing', `The file has only ${all.length} lines`);
  }
  const from = start + column - 1;
  const after = all.findLastIndex((at) => at <= from + max);
  const whole = from + max >= text.length;
  const lines = all.length;
  if (whole) {
    return { path, text: text.slice(from), from: line, to: lines, lines };
  }
  const end = all[after] ?? 0;
  if (after > line - 1) {
    const next = { line: after + 1, column: 1 };
    return { path, text: text.slice(from, end), from: line, to: after, lines, next };
  }
  const next = { line, column: column + max };
  const piece = text.slice(from, from + max).toWellFormed();
  return { path, text: piece, from: line, to: line, lines, next };
}

// Reads a file that has text. Other files would be damaged by an edit.
export async function open(
  box: Sandbox,
  path: string,
  signal: AbortSignal | undefined,
): Promise<string> {
  const { data } = await box.read(path, { signal });
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
    if (!text.includes('\0')) {
      return text;
    }
  } catch {
    // It has bytes that are no letters.
  }
  throw new SandboxError('type', `This file has no text: ${path}`);
}

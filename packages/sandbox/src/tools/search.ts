import path from 'node:path';
import { without } from '#src/find';
import type { Sandbox } from '#src/sandbox';
import type { Seeking } from '#src/tools/input';

const cfg = { hits: 100, text: 300, timeout: 30_000, unknown: 127 } as const;

/** Where something was found. */
export type Hit = { readonly path: string; readonly line?: number; readonly text?: string };

/** What a search found. */
export type Hits = {
  readonly hits: readonly Hit[];
  /** Whether there is more, or not all files were searched. */
  readonly more: boolean;
};

type Want = Seeking & {
  readonly skip: readonly string[];
  readonly signal: AbortSignal | undefined;
};

function parse(row: string): Hit | undefined {
  const {
    file,
    line,
    text = '',
  } = /^(?<file>.*?):(?<line>\d+):(?<text>.*)$/u.exec(row)?.groups ?? {};
  return file === undefined
    ? undefined
    : {
        path: path.posix.normalize(file),
        line: Number(line),
        text: text.slice(0, cfg.text).toWellFormed(),
      };
}

// Searches where the files are. `find` does not follow links and gives only files, so neither a
// link that leads out nor a pipe that never ends is opened.
export async function search(box: Sandbox, want: Want): Promise<Hits> {
  const { text, name, regex, skip, signal } = want;
  if (text === undefined && name === undefined) {
    throw new Error('Expected `text`, `name` or both');
  }
  // Checks the path, and gives the real one.
  const { path: start } = await box.list(want.path, { max: 1, signal });
  const grep = ['-exec', 'grep', '-n', '-H', regex ? '-E' : '-F', '-e', text ?? '', '{}', '+'];
  const { out, err, code, stopped } = await box.run(
    [
      'find',
      // The dot keeps a folder that is asked for by name from being left out.
      `./${start}/.`,
      ...without(skip),
      '-type',
      'f',
      ...(name === undefined ? [] : ['-name', name]),
      ...(text === undefined ? ['-print'] : grep),
    ],
    { timeout: cfg.timeout, signal },
  );
  const rows = out.split('\n').slice(0, -1);
  const hits = rows
    .map((row) => (text === undefined ? { path: path.posix.normalize(row) } : parse(row)))
    .filter((hit) => hit !== undefined);
  if (hits.length === 0 && (code === cfg.unknown || (regex && err !== ''))) {
    throw new Error(`The search failed: ${err.slice(0, cfg.text).toWellFormed()}`);
  }
  return {
    hits: hits.slice(0, cfg.hits),
    more: hits.length > cfg.hits || stopped !== undefined,
  };
}

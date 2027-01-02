import { clean } from '#src/clean';

// Deeper lists look the same, or a hostile page could make the text many times longer.
const cfg = { indent: 8, href: 2000 } as const;

const safe = new Set(['http:', 'https:', 'mailto:', 'tel:']);

// Links that run something, hold data or only jump within the page are left out.
function target(href: string): string | undefined {
  const url = href.trim().replaceAll(/[\p{Cc}\s]+/gu, (space) => (space === ' ' ? '%20' : ''));
  const scheme = /^[a-z][a-z\d+.-]*:/iu.exec(url)?.[0].toLowerCase();
  const usable = url !== '' && !url.startsWith('#') && url.length <= cfg.href;
  return usable && (scheme === undefined || safe.has(scheme))
    ? url.replaceAll('(', '%28').replaceAll(')', '%29')
    : undefined;
}

function squeeze(text: string): string {
  return text
    .replaceAll(/ {2,}/gu, ' ')
    .replaceAll(/ ?\n ?/gu, '\n')
    .trim();
}

// A line of text must not become a heading or the start of code.
function escape(text: string): string {
  return text.replaceAll(/^(?=#{1,6}\s|```|~~~)/gmu, '\\');
}

type Table = { readonly rows: string[][]; cell: boolean };

/** Puts Markdown together, from calls in the order of the page. */
export type Writer = {
  /** Adds text to the current block, or a line break as `\n`. */
  text(data: string): void;
  /** Ends the current block. */
  end(): void;
  heading(level: number): void;
  /** Begins a link, or ends it without an address. */
  link(href?: string): void;
  list(open: boolean, ordered: boolean): void;
  /** Begins an item, with a number of its own if the list goes on from an earlier one. */
  item(count?: number): void;
  quote(open: boolean): void;
  code(open: boolean): void;
  table(open: boolean): void;
  row(): void;
  cell(open: boolean): void;
  result(): string;
};

type State = {
  parts: string[];
  readonly blocks: string[];
  readonly lists: { readonly ordered: boolean; count: number }[];
  link?: { readonly href: string; at: number } | undefined;
  table?: Table | undefined;
  tables: number;
  heading: number;
  quotes: number;
  marker: string;
  code: boolean;
  tight: boolean;
};

function wrap(state: State): void {
  const { link: open, parts } = state;
  if (open) {
    const label = parts.splice(open.at).join('');
    const text = squeeze(label).replaceAll('\n', ' ');
    parts.push(text === '' ? ' ' : label.replace(/\S[^]*\S|\S/u, () => `[${text}](${open.href})`));
    open.at = 0;
  }
}

function push(state: State, text: string, close = false): void {
  const { blocks, tight } = state;
  if (blocks.length > 0) {
    blocks.push(close && tight ? '\n' : '\n\n');
  }
  blocks.push(text);
  state.tight = close;
}

// Every line of a block begins with the marks of the quote and the list around it.
function place(state: State, text: string): void {
  const { lists, marker, quotes } = state;
  const deep = Math.min(lists.length, cfg.indent);
  const quote = quotes > 0 ? '> ' : '';
  const indent = '  '.repeat(Math.max(0, deep - 1));
  const rest = `${quote}${indent}${deep > 0 ? '  ' : ''}`;
  const first = marker === '' ? rest : `${quote}${indent}${marker}`;
  push(state, first + text.replaceAll('\n', `\n${rest}`), deep > 0 || marker !== '');
  state.marker = '';
}

function flush(state: State): void {
  if (state.table?.cell === true) {
    state.parts.push(' ');
    return;
  }
  wrap(state);
  const text = squeeze(state.parts.join(''));
  state.parts = [];
  if (text === '') {
    return;
  }
  if (state.heading > 0) {
    push(state, `${'#'.repeat(state.heading)} ${text.replaceAll('\n', ' ')}`);
  } else {
    place(state, escape(text));
  }
}

function fence(state: State): void {
  const text = state.parts.join('').replace(/^\n/u, '').trimEnd();
  state.parts = [];
  if (text !== '') {
    const mark = /^ {0,3}```/mu.test(text) ? '~~~' : '```';
    push(state, `${mark}\n${text}\n${mark}`);
  }
}

// A table with one column only gives a page its form, so its rows are plain text.
export function grid(all: readonly (readonly string[])[]): string {
  const full = all.filter((row) => row.some((text) => text !== ''));
  if (full.every((row) => row.length === 1)) {
    return full.map((row) => escape(row.join(''))).join('\n\n');
  }
  const lines = full.map(
    (row) => `| ${row.map((text) => text.replaceAll('|', String.raw`\|`)).join(' | ')} |`,
  );
  const line = `|${' --- |'.repeat(full[0]?.length ?? 0)}`;
  return lines.toSpliced(1, 0, line).join('\n');
}

function cell(state: State, own: Table, open: boolean): void {
  if (own.cell) {
    wrap(state);
    own.rows.at(-1)?.push(squeeze(state.parts.join('')).replaceAll('\n', ' '));
    state.parts = [];
  } else {
    flush(state);
  }
  own.cell = open;
}

// A table in a cell of another becomes text of that cell.
function table(state: State, open: boolean): void {
  flush(state);
  state.tables += open ? 1 : -1;
  if (open) {
    state.table ??= { rows: [], cell: false };
  } else if (state.tables === 0 && state.table) {
    cell(state, state.table, false);
    const text = grid(state.table.rows);
    state.table = undefined;
    if (text !== '') {
      push(state, text);
    }
  }
}

function link(state: State, href: string | undefined): void {
  wrap(state);
  const url = href === undefined || state.code ? undefined : target(href);
  state.link = url === undefined ? undefined : { href: url, at: state.parts.length };
}

function item(state: State, count: number | undefined): void {
  flush(state);
  const list = state.lists.at(-1);
  if (list) {
    list.count = count ?? list.count + 1;
  }
  if (!state.table) {
    state.marker = list?.ordered === true ? `${list.count}. ` : '- ';
  }
}

function code(state: State, open: boolean): void {
  if (state.table) {
    flush(state);
  } else if (open) {
    flush(state);
    state.code = true;
  } else {
    fence(state);
    state.code = false;
  }
}

export function createWriter(): Writer {
  const state: State = {
    parts: [],
    blocks: [],
    lists: [],
    tables: 0,
    heading: 0,
    quotes: 0,
    marker: '',
    code: false,
    tight: false,
  };
  const writer: Writer = {
    text: (data) => {
      state.parts.push(state.code || data === '\n' ? data : data.replaceAll(/\s+/gu, ' '));
    },
    end: () => {
      if (!state.code) {
        flush(state);
      }
    },
    heading: (level) => {
      flush(state);
      state.heading = level;
    },
    link: (href) => {
      link(state, href);
    },
    list: (open, ordered) => {
      flush(state);
      state.marker = '';
      if (open) {
        state.lists.push({ ordered, count: 0 });
      } else {
        state.lists.pop();
      }
    },
    item: (count) => {
      item(state, count);
    },
    quote: (open) => {
      flush(state);
      state.quotes += open ? 1 : -1;
    },
    code: (open) => {
      code(state, open);
    },
    table: (open) => {
      table(state, open);
    },
    row: () => {
      if (state.tables === 1 && state.table) {
        cell(state, state.table, false);
        state.table.rows.push([]);
      }
    },
    cell: (open) => {
      if (state.tables === 1 && state.table) {
        if (state.table.rows.length === 0) {
          state.table.rows.push([]);
        }
        cell(state, state.table, open);
      } else {
        flush(state);
      }
    },
    result: () => {
      flush(state);
      return clean(state.blocks.join(''));
    },
  };
  return writer;
}

import { clean } from '#src/clean';
import { grid } from '#src/markdown';
import { classify, show } from '#src/office/format';
import type { Format } from '#src/office/format';
import { enter, find } from '#src/office/pack';
import type { Link, Pack } from '#src/office/pack';
import { count, on } from '#src/office/xml';
import type { Attributes } from '#src/office/xml';
import type { Sheet } from '#src/reply';

const cfg = { letters: 26, digits: 36, before: 9 } as const;

// The same for all sheets of a file.
type Shared = {
  readonly texts: readonly string[];
  readonly formats: readonly Format[];
  /** Days are counted from 1904, as in old files of a Mac. */
  readonly old: boolean;
};

function tidy(text: string): string {
  return clean(text).replaceAll(/\s+/gu, ' ').trim();
}

// Texts are kept once for the whole file, and cells name their place in the list.
async function readTexts(pack: Pack, part: string | undefined): Promise<readonly string[]> {
  const texts: string[] = [];
  let parts: string[] = [];
  let inside = false;
  await pack.walk(part, {
    // How the text is spoken, in Japanese.
    skip: (name) => name === 'rPh',
    open: (name): void => {
      inside = name === 't';
      if (name === 'si') {
        parts = [];
      }
    },
    close: (name): void => {
      inside = false;
      if (name === 'si') {
        texts.push(tidy(parts.join('')));
      }
    },
    text: (text): void => {
      if (inside) {
        parts.push(text);
      }
    },
  });
  return texts;
}

async function readFormats(pack: Pack, part: string | undefined): Promise<readonly Format[]> {
  const codes = new Map<number, string>();
  const formats: Format[] = [];
  let cells = false;
  await pack.walk(part, {
    open: (name, attrs): void => {
      const id = count(attrs, 'numFmtId') ?? 0;
      if (name === 'numFmt') {
        codes.set(id, attrs.get('formatCode') ?? '');
      } else if (name === 'cellXfs') {
        cells = true;
      } else if (name === 'xf' && cells) {
        formats.push(classify(id, codes.get(id)));
      }
    },
    close: (name): void => {
      cells &&= name !== 'cellXfs';
    },
  });
  return formats;
}

// The number of a column from an address such as `AB12`.
function column(ref: string): number | undefined {
  const name = /^[A-Z]{1,3}/u.exec(ref)?.[0];
  if (name === undefined) {
    return undefined;
  }
  let sum = 0;
  for (const letter of name) {
    // A is 10 as a digit, and 1 as a column.
    sum = sum * cfg.letters + Number.parseInt(letter, cfg.digits) - cfg.before;
  }
  return sum;
}

function value(text: string, attrs: Attributes, { texts, formats, old }: Shared): string {
  const type = attrs.get('t') ?? 'n';
  if (type === 's') {
    return texts[Number(text)] ?? '';
  }
  if (type === 'b') {
    return text === '1' ? 'TRUE' : 'FALSE';
  }
  const number = Number(text);
  return type === 'n' && text.trim() !== '' && Number.isFinite(number)
    ? show(number, formats[count(attrs, 's') ?? 0], old)
    : tidy(text);
}

type Row = ReadonlyMap<number, string>;

// Rows with the same columns. Those that are always empty are left out.
function table(rows: readonly Row[]): string {
  const columns = [...new Set(rows.flatMap((row) => [...row.keys()]))].toSorted(
    (one, other) => one - other,
  );
  return grid(rows.map((row) => columns.map((at) => row.get(at) ?? '')));
}

// A line above a table, such as its name, is no row of it.
function block(rows: readonly Row[]): readonly string[] {
  const first = rows.findIndex((row) => row.size > 1);
  const above = first > 0 ? rows.slice(0, first) : [];
  return [...above.map((row) => table([row])), table(rows.slice(above.length))];
}

async function readRows(pack: Pack, part: string, shared: Shared): Promise<readonly string[]> {
  const blocks: Row[][] = [];
  let row = new Map<number, string>();
  let cell: Attributes = new Map();
  let parts: string[] = [];
  const now = { row: 0, filled: 0, column: 0, text: false };
  await pack.walk(part, {
    skip: (name) => name === 'rPh' || name === 'f',
    open: (name, attrs): void => {
      now.text = name === 'v' || name === 't';
      if (name === 'row') {
        row = new Map();
        now.row = count(attrs, 'r') ?? now.row + 1;
        now.column = 0;
      } else if (name === 'c') {
        cell = attrs;
        parts = [];
        now.column = column(attrs.get('r') ?? '') ?? now.column + 1;
      }
    },
    close: (name): void => {
      now.text = false;
      if (name === 'c') {
        const text = value(parts.join(''), cell, shared);
        if (text !== '' && parts.length > 0) {
          row.set(now.column, text);
        }
      } else if (name === 'row' && row.size > 0) {
        if (now.row !== now.filled + 1 || blocks.length === 0) {
          blocks.push([]);
        }
        blocks.at(-1)?.push(row);
        now.filled = now.row;
      }
    },
    text: (text): void => {
      if (now.text) {
        parts.push(text);
      }
    },
  });
  return blocks.flatMap((rows) => block(rows));
}

type Tab = { readonly name: string; readonly shown: boolean; readonly link: Link | undefined };

// Reads the sheets of an Excel file that are shown.
export async function sheets(pack: Pack): Promise<readonly Sheet[]> {
  const links = await pack.links(pack.main);
  const tabs: Tab[] = [];
  let old = false;
  await enter(pack, 'workbook', {
    open: (name, attrs): void => {
      if (name === 'workbookPr') {
        old = attrs.has('date1904') && on(attrs, 'date1904');
      } else if (name === 'sheet') {
        tabs.push({
          name: tidy(attrs.get('name') ?? ''),
          shown: (attrs.get('state') ?? 'visible') === 'visible',
          link: links.get(attrs.get('id') ?? ''),
        });
      }
    },
  });
  const shared = {
    old,
    texts: await readTexts(pack, find(links, 'sharedStrings')),
    formats: await readFormats(pack, find(links, 'styles')),
  };
  const pages: Sheet[] = [];
  for (const [at, { name, shown, link }] of tabs.entries()) {
    if (shown && link?.type.endsWith('/worksheet') === true) {
      const blocks = await readRows(pack, link.target, shared);
      const text = blocks.length === 0 ? '' : [`# ${name}`, ...blocks].join('\n\n');
      pages.push({ page: at + 1, name, text });
    }
  }
  return pages;
}

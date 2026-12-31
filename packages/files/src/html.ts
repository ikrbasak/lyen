import { Parser } from 'htmlparser2';
import { clean } from '#src/clean';
import { FileError } from '#src/error';
import { createWriter } from '#src/markdown';
import type { Writer } from '#src/markdown';

// Together they keep the slowest page that can be made to about a second.
const cfg = { size: 10_000_000, depth: 500 } as const;

/** The text of a page. */
export type Html = {
  /** What the page calls itself, or an empty text. */
  readonly title: string;
  /** Markdown with the headings, lists, links, tables, quotes and code of the page. */
  readonly text: string;
};

// Never text for a reader, or only a way around the site.
const skipped = new Set(
  'script style noscript template nav menu iframe object embed svg math canvas audio video button select textarea datalist'.split(
    ' ',
  ),
);

const blocks = new Set(
  'address article aside body caption center dd details dialog div dl dt fieldset figcaption figure footer form head header hr html legend main p section summary'.split(
    ' ',
  ),
);

type Attributes = Readonly<Record<string, string>>;

function hides(name: string, attrs: Attributes): boolean {
  return (
    skipped.has(name) ||
    'hidden' in attrs ||
    attrs['aria-hidden'] === 'true' ||
    attrs.role === 'navigation'
  );
}

type Tag = { open(writer: Writer, attrs: Attributes): void; close(writer: Writer): void };

function skip(): void {
  // Nothing to do.
}

function block(writer: Writer): void {
  writer.end();
}

function list(ordered: boolean): Tag {
  return {
    open: (writer): void => {
      writer.list(true, ordered);
    },
    close: (writer): void => {
      writer.list(false, ordered);
    },
  };
}

const cell: Tag = {
  open: (writer) => {
    writer.cell(true);
  },
  close: (writer) => {
    writer.cell(false);
  },
};

// Tags that stand for one call when they open and one when they close.
function pair(name: 'code' | 'quote' | 'table'): Tag {
  return {
    open: (writer): void => {
      writer[name](true);
    },
    close: (writer): void => {
      writer[name](false);
    },
  };
}

function heading(level: number): Tag {
  return {
    open: (writer): void => {
      writer.heading(level);
    },
    close: (writer): void => {
      writer.heading(0);
    },
  };
}

const tags = new Map<string, Tag>([
  ...Array.from(blocks, (name): [string, Tag] => [name, { open: block, close: block }]),
  ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((name, at): [string, Tag] => [name, heading(at + 1)]),
  ['ul', list(false)],
  ['ol', list(true)],
  [
    'li',
    {
      open: (writer): void => {
        writer.item();
      },
      close: block,
    },
  ],
  ['blockquote', pair('quote')],
  ['pre', pair('code')],
  ['table', pair('table')],
  [
    'tr',
    {
      open: (writer): void => {
        writer.row();
      },
      close: skip,
    },
  ],
  ['td', cell],
  ['th', cell],
  [
    'br',
    {
      open: (writer): void => {
        writer.text('\n');
      },
      close: skip,
    },
  ],
  [
    'img',
    {
      open: (writer, { alt = '' }): void => {
        writer.text(alt === '' ? '' : ` ${alt} `);
      },
      close: skip,
    },
  ],
  [
    'a',
    {
      open: (writer, { href }): void => {
        writer.link(href);
      },
      close: (writer): void => {
        writer.link();
      },
    },
  ],
]);

/**
 * Turns a page into Markdown for `split` or `createSearch` with `markdown`.
 * Leaves out scripts, styles, navigation, forms and what is hidden. Reads any
 * HTML, however broken. It never runs or fetches anything. Throws a
 * {@link FileError} with the reason `limit` if the page has more than 10 million
 * characters or 500 tags inside each other.
 *
 * @param source - The HTML.
 * @returns The title and the text. A page that builds itself with scripts has little or no text.
 *
 * @example
 * ```ts
 * const { title, text } = html(await readFile("guide.html", "utf8"));
 * await docs.add([{ id: "guide", text, data: { title } }]);
 * ```
 */
export function html(source: string): Html {
  if (source.length > cfg.size) {
    throw new FileError('limit', `The HTML has more than ${cfg.size} characters`);
  }
  const writer = createWriter();
  const title: string[] = [];
  let depth = 0;
  // How deep the outermost tag is that is left out, or 0.
  let hidden = 0;
  let named = false;
  const parser = new Parser({
    onopentag: (name, attrs): void => {
      depth += 1;
      if (depth > cfg.depth) {
        throw new FileError('limit', `The HTML has more than ${cfg.depth} tags inside each other`);
      }
      if (hidden > 0) {
        return;
      }
      if (hides(name, attrs)) {
        hidden = depth;
      } else {
        named = name === 'title';
        tags.get(name)?.open(writer, attrs);
      }
    },
    onclosetag: (name): void => {
      if (hidden === 0) {
        named = false;
        tags.get(name)?.close(writer);
      } else if (hidden === depth) {
        hidden = 0;
      }
      depth -= 1;
    },
    ontext: (data): void => {
      if (hidden === 0) {
        if (named) {
          title.push(data);
        } else {
          writer.text(data);
        }
      }
    },
  });
  parser.write(source);
  parser.end();
  const res: Html = {
    title: clean(title.join('')).replaceAll(/\s+/gu, ' ').trim(),
    text: writer.result(),
  };
  return res;
}

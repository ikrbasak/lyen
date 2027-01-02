import { createWriter } from '#src/markdown';
import { createLists } from '#src/office/lists';
import { enter, find } from '#src/office/pack';
import type { Pack } from '#src/office/pack';
import { begin, sign, write } from '#src/office/paragraph';
import type { Parts, State } from '#src/office/paragraph';
import { note, readNumbers, readStyles } from '#src/office/styles';
import { count, on } from '#src/office/xml';
import type { Attributes, Visitor } from '#src/office/xml';
import type { Page } from '#src/reply';

// The widest table of Word. A file must not ask for more.
const cfg = { columns: 63 } as const;

// Deleted or moved away, there for older programs, or how a word is spoken.
const skipped = new Set(['del', 'moveFrom', 'Fallback', 'rt']);

// The marks of notes at the end have a letter more, because both kinds count from 1.
const notes = new Map([
  ['footnote', ''],
  ['endnote', 'e'],
]);

const opening = new Map<string, (state: State, attrs: Attributes) => void>([
  [
    'p',
    ({ writer, paras }): void => {
      writer.end();
      paras.push({ look: {}, begun: false, contents: false });
    },
  ],
  [
    'pPr',
    (state): void => {
      state.props = true;
    },
  ],
  [
    'pStyle',
    ({ paras, styles }, attrs): void => {
      const para = paras.at(-1);
      if (para) {
        const { contents = false, ...look } = styles(attrs.get('val') ?? '');
        Object.assign(para, { contents, look: { ...look, ...para.look } });
      }
    },
  ],
  [
    'vanish',
    (state, attrs): void => {
      state.hidden = !state.props && on(attrs);
    },
  ],
  [
    't',
    (state): void => {
      state.text = true;
    },
  ],
  [
    'hyperlink',
    (state, attrs): void => {
      begin(state);
      const link = state.links.get(attrs.get('id') ?? '');
      state.writer.link(link?.outside === true ? link.target : undefined);
    },
  ],
  [
    'tab',
    (state): void => {
      sign(state, ' ');
    },
  ],
  [
    'br',
    (state): void => {
      sign(state, '\n');
    },
  ],
  [
    'cr',
    (state): void => {
      sign(state, '\n');
    },
  ],
  [
    'noBreakHyphen',
    (state): void => {
      sign(state, '-');
    },
  ],
  [
    'docPr',
    (state, attrs): void => {
      write(state, ` ${attrs.get('descr') ?? ''} `);
    },
  ],
  [
    'tbl',
    (state): void => {
      if (state.tables === 0) {
        state.lists.set();
      }
      state.tables += 1;
      state.writer.table(true);
    },
  ],
  [
    'tr',
    ({ writer }): void => {
      writer.row();
    },
  ],
  [
    'tc',
    (state): void => {
      state.wide = 0;
      state.writer.cell(true);
    },
  ],
  [
    'gridSpan',
    (state, attrs): void => {
      state.wide = Math.min(count(attrs) ?? 1, cfg.columns) - 1;
    },
  ],
]);

const closing = new Map<string, (state: State) => void>([
  [
    'p',
    ({ writer, paras }): void => {
      paras.pop();
      writer.end();
      // What is left of the paragraph around a text box.
      writer.heading(paras.at(-1)?.look.heading ?? 0);
    },
  ],
  [
    'pPr',
    (state): void => {
      state.props = false;
      begin(state);
    },
  ],
  [
    'r',
    (state): void => {
      state.hidden = false;
    },
  ],
  [
    't',
    (state): void => {
      state.text = false;
    },
  ],
  [
    'hyperlink',
    ({ writer }): void => {
      writer.link();
    },
  ],
  [
    'tbl',
    (state): void => {
      state.tables -= 1;
      state.writer.table(false);
    },
  ],
  [
    'tc',
    (state): void => {
      state.writer.cell(false);
      for (; state.wide > 0; state.wide -= 1) {
        state.writer.cell(true);
        state.writer.cell(false);
      }
    },
  ],
]);

function createReader(parts: Parts): Visitor {
  const state: State = {
    ...parts,
    lists: createLists(parts.writer),
    paras: [],
    props: false,
    hidden: false,
    text: false,
    tables: 0,
    wide: 0,
    note: '',
  };
  const visitor: Visitor = {
    open: (name, attrs) => {
      const kind = notes.get(name.replace('Reference', ''));
      const para = state.paras.at(-1);
      if (kind !== undefined) {
        const mark = `[^${kind}${attrs.get('id') ?? ''}]`;
        if (notes.has(name)) {
          state.note = `${mark}: `;
        } else {
          write(state, mark);
        }
      } else if (state.props && para) {
        note(para.look, name, attrs);
      }
      opening.get(name)?.(state, attrs);
    },
    close: (name) => {
      closing.get(name)?.(state);
    },
    text: (text) => {
      if (state.text) {
        write(state, text);
      }
    },
    // The lines between a text and its notes are notes with a type.
    skip: (name, attrs) =>
      skipped.has(name) || name.endsWith('Change') || (notes.has(name) && attrs.has('type')),
  };
  return visitor;
}

// Reads a Word file as one page.
export async function document(pack: Pack): Promise<readonly Page[]> {
  const links = await pack.links(pack.main);
  const writer = createWriter();
  const parts = {
    writer,
    links,
    styles: await readStyles(pack, links),
    numbers: await readNumbers(pack, links),
  };
  await enter(pack, 'document', createReader(parts));
  for (const kind of ['footnotes', 'endnotes']) {
    const part = find(links, kind);
    if (part !== undefined) {
      await pack.walk(part, createReader({ ...parts, links: await pack.links(part) }));
    }
  }
  return [{ page: 1, text: writer.result() }];
}

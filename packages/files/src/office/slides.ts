import { createWriter } from '#src/markdown';
import type { Writer } from '#src/markdown';
import { createLists } from '#src/office/lists';
import type { Lists } from '#src/office/lists';
import { enter, find } from '#src/office/pack';
import type { Link, Pack } from '#src/office/pack';
import { count, on } from '#src/office/xml';
import type { Attributes, Visitor } from '#src/office/xml';
import type { Page } from '#src/reply';

const cfg = { levels: 9 } as const;

const titles = new Set(['title', 'ctrTitle']);
// The date, the number and the line at the bottom are the same on every slide.
const repeated = new Set(['dt', 'ftr', 'hdr', 'sldNum', 'sldImg']);
// Places with points, unless a paragraph says that it has none. One without a type is such a place.
const pointed = new Set(['body', 'obj', '']);
// What a text box is, because it fills no place.
const box = 'box';

type Parts = {
  readonly writer: Writer;
  readonly links: ReadonlyMap<string, Link>;
  /** Notes show their slide again, and only their text is wanted. */
  readonly notes: boolean;
};

type State = Parts & {
  readonly lists: Lists;
  place: string;
  level: number;
  point: 'none' | 'point' | 'number' | undefined;
  begun: boolean;
  text: boolean;
  // The numbers of the list so far, by level.
  counts: number[];
};

function advance({ counts, level }: State): number {
  counts.length = Math.min(counts.length, level + 1);
  const res = (counts[level] ?? 0) + 1;
  counts[level] = res;
  return res;
}

function begin(state: State): void {
  if (state.begun) {
    return;
  }
  state.begun = true;
  const { place, notes, level, lists } = state;
  const { point = !notes && pointed.has(place) ? 'point' : 'none' } = state;
  const title = !notes && titles.has(place);
  if (title || point === 'none') {
    state.counts = [];
    lists.set();
  } else {
    lists.set({ level, count: point === 'number' ? advance(state) : undefined });
  }
  state.writer.heading(title ? 1 : 0);
}

function write(state: State, text: string): void {
  if (!repeated.has(state.place)) {
    begin(state);
    state.writer.text(text);
  }
}

const opening = new Map<string, (state: State, attrs: Attributes) => void>([
  // Every shape, picture and table begins with this.
  [
    'cNvPr',
    (state, attrs): void => {
      const text = attrs.get('descr') ?? '';
      Object.assign(state, { place: box, point: 'none', begun: false, counts: [] });
      if (!state.notes && text !== '') {
        write(state, text);
        state.writer.end();
      }
    },
  ],
  [
    'ph',
    (state, attrs): void => {
      state.place = attrs.get('type') ?? '';
    },
  ],
  [
    'p',
    (state): void => {
      state.writer.end();
      Object.assign(state, { level: 0, point: undefined, begun: false });
    },
  ],
  [
    'pPr',
    (state, attrs): void => {
      state.level = Math.min(count(attrs, 'lvl') ?? 0, cfg.levels - 1);
    },
  ],
  [
    'buNone',
    (state): void => {
      state.point = 'none';
    },
  ],
  [
    'buChar',
    (state): void => {
      state.point = 'point';
    },
  ],
  [
    'buAutoNum',
    (state): void => {
      state.point = 'number';
    },
  ],
  [
    't',
    (state): void => {
      state.text = true;
    },
  ],
  [
    'br',
    (state): void => {
      write(state, '\n');
    },
  ],
  [
    'hlinkClick',
    (state, attrs): void => {
      const link = state.links.get(attrs.get('id') ?? '');
      if (link?.outside === true && !repeated.has(state.place)) {
        begin(state);
        state.writer.link(link.target);
      }
    },
  ],
  [
    'tbl',
    ({ writer, lists }): void => {
      lists.set();
      writer.table(true);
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
    ({ writer }): void => {
      writer.cell(true);
    },
  ],
]);

const closing = new Map<string, (state: State) => void>([
  [
    't',
    (state): void => {
      state.text = false;
    },
  ],
  [
    'r',
    ({ writer }): void => {
      writer.link();
    },
  ],
  [
    'p',
    ({ writer }): void => {
      writer.end();
      writer.heading(0);
    },
  ],
  [
    'tc',
    ({ writer }): void => {
      writer.cell(false);
    },
  ],
  [
    'tbl',
    ({ writer }): void => {
      writer.table(false);
    },
  ],
]);

function createReader(parts: Parts): Visitor {
  const state: State = {
    ...parts,
    lists: createLists(parts.writer),
    place: box,
    level: 0,
    point: undefined,
    begun: false,
    text: false,
    counts: [],
  };
  const visitor: Visitor = {
    skip: (name) => name === 'Fallback',
    open: (name, attrs) => {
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
  };
  return visitor;
}

async function readNotes(pack: Pack, part: string | undefined): Promise<string> {
  if (part === undefined) {
    return '';
  }
  const writer = createWriter();
  await pack.walk(part, createReader({ writer, links: await pack.links(part), notes: true }));
  const text = writer.result();
  return text === '' ? '' : `## Notes\n\n${text}`;
}

// Gives nothing for a slide that is not shown.
async function readSlide(pack: Pack, part: string): Promise<string | undefined> {
  const links = await pack.links(part);
  const writer = createWriter();
  const reader = createReader({ writer, links, notes: false });
  let shown = true;
  await pack.walk(part, {
    ...reader,
    open: (name, attrs): void => {
      shown &&= name !== 'sld' || on(attrs, 'show');
      reader.open?.(name, attrs);
    },
  });
  if (!shown) {
    return undefined;
  }
  const texts = [writer.result(), await readNotes(pack, find(links, 'notesSlide'))];
  return texts.filter((text) => text !== '').join('\n\n');
}

// Reads the slides of a PowerPoint file that are shown.
export async function slides(pack: Pack): Promise<readonly Page[]> {
  const links = await pack.links(pack.main);
  const order: string[] = [];
  await enter(pack, 'presentation', {
    open: (name, attrs): void => {
      if (name === 'sldId') {
        order.push(links.get(attrs.get('id') ?? '')?.target ?? '');
      }
    },
  });
  const pages: Page[] = [];
  for (const [at, part] of order.entries()) {
    const text = await readSlide(pack, part);
    if (text !== undefined) {
      pages.push({ page: at + 1, text });
    }
  }
  return pages;
}

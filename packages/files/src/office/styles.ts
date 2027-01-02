import type { Place } from '#src/office/lists';
import { count } from '#src/office/xml';
import type { Attributes } from '#src/office/xml';
import { find } from '#src/office/pack';
import type { Link, Pack } from '#src/office/pack';

// Markdown has six levels of headings, and Word has nine of lists.
const cfg = { headings: 6, levels: 9 } as const;

/** What a paragraph says about itself, or its style does. */
export type Look = {
  /** The level of its heading, from 1, or 0 for text. */
  heading?: number;
  list?: string;
  level?: number;
};

// Reads one property of a paragraph, in a document or in a style.
export function note(look: Look, name: string, attrs: Attributes): void {
  if (name === 'outlineLvl') {
    const level = count(attrs) ?? cfg.headings;
    look.heading = level < cfg.headings ? level + 1 : 0;
  } else if (name === 'numId') {
    look.list = attrs.get('val') ?? '0';
  } else if (name === 'ilvl') {
    look.level = Math.min(count(attrs) ?? 0, cfg.levels - 1);
  }
}

type Style = Look & { base?: string; contents?: boolean };

/** What the style of a paragraph gives it. `contents` marks a line of the list of contents. */
export type Styles = (id: string) => Look & { readonly contents?: boolean };

// Names are in English in every language of Word, but ids are not.
function named(style: Style, name: string): void {
  const level = /^heading (?<level>[1-6])$/iu.exec(name)?.groups?.level;
  if (level !== undefined || /^title$/iu.test(name)) {
    style.heading ??= Number(level ?? 1);
  }
  style.contents = /^toc (?:\d|heading)/iu.test(name);
}

export async function readStyles(pack: Pack, links: ReadonlyMap<string, Link>): Promise<Styles> {
  const styles = new Map<string, Style>();
  let style: Style = {};
  await pack.walk(find(links, 'styles'), {
    skip: (name) => name.endsWith('Change'),
    open: (name, attrs): void => {
      if (name === 'style') {
        style = {};
        styles.set(attrs.get('styleId') ?? '', style);
      } else if (name === 'name') {
        named(style, attrs.get('val') ?? '');
      } else if (name === 'basedOn') {
        style.base = attrs.get('val') ?? '';
      } else {
        note(style, name, attrs);
      }
    },
  });
  return (id) => {
    const chain: Style[] = [];
    const seen = new Set<string>();
    for (let at: string | undefined = id; at !== undefined && !seen.has(at);) {
      seen.add(at);
      const own: Style = styles.get(at) ?? {};
      chain.unshift(own);
      at = own.base;
    }
    // What a style says itself wins over what it is based on.
    const res: Style = {};
    for (const own of chain) {
      Object.assign(res, own);
    }
    return res;
  };
}

type Level = { start: number; ordered: boolean };

type List = { kind: string; key: string; readonly starts: Map<number, number> };

/** Counts on in a list, and says what the next paragraph in it begins with. */
export type Numbers = (look: Look) => Place | undefined;

type Kinds = {
  readonly kinds: ReadonlyMap<string, ReadonlyMap<number, Level>>;
  readonly lists: ReadonlyMap<string, List>;
};

async function readLists(pack: Pack, links: ReadonlyMap<string, Link>): Promise<Kinds> {
  const kinds = new Map<string, Map<number, Level>>();
  const lists = new Map<string, List>();
  let levels = new Map<number, Level>();
  let level: Level = { start: 1, ordered: false };
  let list: List = { kind: '', key: '', starts: new Map() };
  let depth = 0;
  const handlers = new Map<string, (attrs: Attributes) => void>([
    [
      'abstractNum',
      (attrs): void => {
        levels = new Map();
        kinds.set(attrs.get('abstractNumId') ?? '', levels);
      },
    ],
    [
      'lvl',
      (attrs): void => {
        level = { start: 1, ordered: false };
        levels.set(count(attrs, 'ilvl') ?? 0, level);
      },
    ],
    [
      'start',
      (attrs): void => {
        level.start = count(attrs) ?? 1;
      },
    ],
    [
      'numFmt',
      (attrs): void => {
        level.ordered = !['bullet', 'none'].includes(attrs.get('val') ?? '');
      },
    ],
    [
      'num',
      (attrs): void => {
        // A list may say again what its levels look like. That is not for the others of its kind.
        levels = new Map();
        list = { kind: '', key: '', starts: new Map() };
        lists.set(attrs.get('numId') ?? '', list);
      },
    ],
    [
      'abstractNumId',
      (attrs): void => {
        // Lists of the same kind go on counting, unless one begins anew.
        list.kind = attrs.get('val') ?? '';
        list.key = `kind ${list.kind}`;
      },
    ],
    [
      'lvlOverride',
      (attrs): void => {
        depth = count(attrs, 'ilvl') ?? 0;
      },
    ],
    [
      'startOverride',
      (attrs): void => {
        list.key = `list ${lists.size}`;
        list.starts.set(depth, count(attrs) ?? 1);
      },
    ],
  ]);
  await pack.walk(find(links, 'numbering'), {
    open: (name, attrs): void => {
      handlers.get(name)?.(attrs);
    },
  });
  return { kinds, lists };
}

export async function readNumbers(pack: Pack, links: ReadonlyMap<string, Link>): Promise<Numbers> {
  const { kinds, lists } = await readLists(pack, links);
  const counts = new Map<string, number[]>();

  function advance({ key, kind, starts }: List, level: number): Place {
    const own = kinds.get(kind)?.get(level);
    const now = counts.get(key) ?? [];
    counts.set(key, now);
    // What is deeper begins again.
    now.length = Math.min(now.length, level + 1);
    const value = (now[level] ?? (starts.get(level) ?? own?.start ?? 1) - 1) + 1;
    now[level] = value;
    return { level, count: own?.ordered === true ? value : undefined };
  }

  return ({ list = '0', level = 0 }) => {
    const own = lists.get(list);
    return own ? advance(own, level) : undefined;
  };
}

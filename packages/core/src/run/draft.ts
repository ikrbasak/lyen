import type { Reply } from '#src/agent/job';

type Plain = Readonly<Record<string, unknown>> | object;
type Special = Date | RegExp | URL | ReadonlyMap<unknown, unknown> | ReadonlySet<unknown>;

/**
 * An answer that is still being written. Any part can be missing, and a text
 * can be cut off, so a choice of texts is just a text here. Nothing is checked
 * against the schema yet.
 */
export type Draft<TData> = TData extends string
  ? string
  : TData extends number | boolean | bigint | null | undefined
    ? TData
    : TData extends Special
      ? unknown
      : TData extends readonly (infer TItem)[]
        ? readonly Draft<TItem>[]
        : TData extends Plain
          ? { readonly [TKey in keyof TData]?: Draft<TData[TKey]> }
          : unknown;

/** What the drafts of a run are: those of the structured answer of an agent. */
export type Drafted<TData> = unknown extends TData
  ? unknown
  : TData extends Reply<infer TAnswer>
    ? TAnswer extends object
      ? Draft<TAnswer>
      : never
    : never;

type Read = {
  readonly value: unknown;
  readonly at: number;
  /** Whether the text ended before the value did. */
  readonly cut: boolean;
};

// Stands for a value of which too little is known to show it.
const nothing = Symbol('nothing');

function skip(text: string, from: number): number {
  let at = from;
  while (at < text.length && ' \n\r\t'.includes(text.charAt(at))) {
    at += 1;
  }
  return at;
}

function string(text: string, from: number): Read {
  let at = from + 1;
  while (at < text.length && text[at] !== '"') {
    at += text[at] === '\\' ? 1 + 1 : 1;
  }
  if (at < text.length) {
    return { value: JSON.parse(text.slice(from, at + 1)), at: at + 1, cut: false };
  }
  // Without an escape that is only half there.
  const half = /(?<!\\)(?:\\\\)*(?<rest>\\(?:u[\dA-Fa-f]{0,3})?)$/u.exec(text.slice(from));
  const end = text.length - (half?.groups?.rest?.length ?? 0);
  return { value: JSON.parse(`${text.slice(from, end)}"`), at: text.length, cut: true };
}

// A number at the end can still grow, and a word is unknown until it is whole.
function word(text: string, from: number): Read {
  const [found = ''] = /^[^\s,\]}]*/u.exec(text.slice(from)) ?? [];
  const at = from + found.length;
  const cut = at === text.length;
  if (found === '') {
    throw new SyntaxError('Expected a value');
  }
  return { value: cut ? nothing : JSON.parse(found), at, cut };
}

type Reader = (text: string, at: number) => Read;

function list(text: string, from: number, inner: Reader): Read {
  const items: unknown[] = [];
  let at = skip(text, from + 1);
  while (at < text.length && text[at] !== ']') {
    const item = inner(text, at);
    if (item.value !== nothing) {
      items.push(item.value);
    }
    at = skip(text, item.at);
    at = text[at] === ',' ? skip(text, at + 1) : at;
    if (item.cut) {
      return { value: items, at: text.length, cut: true };
    }
  }
  return { value: items, at: at + 1, cut: at >= text.length };
}

function record(text: string, from: number, inner: Reader): Read {
  const items: [string, unknown][] = [];
  let at = skip(text, from + 1);
  while (at < text.length && text[at] !== '}') {
    const key = inner(text, at);
    const colon = skip(text, key.at);
    const start = skip(text, colon + 1);
    if (key.cut || start >= text.length) {
      return { value: Object.fromEntries(items), at: text.length, cut: true };
    }
    const item = inner(text, start);
    if (item.value !== nothing) {
      items.push([String(key.value), item.value]);
    }
    at = skip(text, item.at);
    at = text[at] === ',' ? skip(text, at + 1) : at;
    if (item.cut) {
      return { value: Object.fromEntries(items), at: text.length, cut: true };
    }
  }
  return { value: Object.fromEntries(items), at: at + 1, cut: at >= text.length };
}

function read(text: string, at: number): Read {
  const kinds: Readonly<Record<string, (text: string, at: number, read: Reader) => Read>> = {
    '{': record,
    '[': list,
    '"': string,
  };
  return (kinds[text.charAt(at)] ?? word)(text, at, read);
}

/**
 * Reads as much as there is of a JSON object or list.
 *
 * @param text - The start of a JSON text.
 * @returns The value so far, or `undefined` if the text is something else.
 */
export function draft(text: string): unknown {
  const at = skip(text, 0);
  if (text[at] !== '{' && text[at] !== '[') {
    return undefined;
  }
  try {
    return read(text, at).value;
  } catch {
    // The model wrote broken JSON, and will be asked to correct it.
    return undefined;
  }
}

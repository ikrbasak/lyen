import { changes, isbook, isnews, news } from '#src/run/book';
import type { Book } from '#src/run/book';

// Finished pieces of progress. They never change, so each is saved only once.
const items = new WeakSet();

/**
 * Marks a piece of progress that will not change any more.
 *
 * @param piece - A new object, which nothing else uses.
 * @returns The same object.
 */
export function item<TPiece extends object>(piece: TPiece): TPiece {
  items.add(piece);
  return piece;
}

type Bag = Readonly<Record<string, unknown>>;

// The key of an object that stands for a saved piece and holds its number, or
// for a list of pieces and holds all their numbers. For a book it holds this
// word and the number of what was added last. A version from before books looks
// for a piece with the word as its number, and fails instead of starting over.
const sign = '#';
const word = 'book';

function isbag(value: unknown): value is Bag {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

// Data that looks like the number of a piece is kept as a piece, so it is never taken for one.
function ispiece(value: unknown): value is Bag {
  return isbag(value) && (items.has(value) || Object.hasOwn(value, sign));
}

function each(value: Bag, change: (value: unknown) => unknown): Bag {
  return Object.fromEntries(Object.entries(value).map(([key, part]) => [key, change(part)]));
}

/** Progress in which each finished piece is replaced by its number. */
export type Packed = {
  readonly state: unknown;
  /** The pieces that have no number yet. They get the next ones. */
  readonly fresh: readonly object[];
  /** The books in it, with the number of what was added last and how many changes they had. */
  readonly books: readonly Shelved[];
};

type Shelved = { readonly book: object; readonly at: number; readonly count: number };

/**
 * Replaces each finished piece by its number, so that only new ones are written.
 * What is new in a book becomes a piece too, which points to the one before it.
 *
 * @param whole - The progress of a run.
 * @param run - The run.
 * @param next - The number of the first new piece.
 * @param find - Reads the number of a piece that was saved before.
 * @returns What to write.
 */
export function pack(
  whole: unknown,
  run: string,
  next: number,
  find: (piece: object) => number | undefined,
): Packed {
  const fresh = new Map<object, number>();
  const books = new Map<object, Shelved>();
  function place(piece: object): number {
    const at = find(piece) ?? fresh.get(piece) ?? next + fresh.size;
    if (at === next + fresh.size) {
      fresh.set(piece, at);
    }
    return at;
  }
  function shelve(value: object, change: (part: unknown) => unknown): number | undefined {
    const old = books.get(value);
    if (old) {
      return old.at;
    }
    const count = changes(value);
    const more = news(value, run);
    if (more === undefined) {
      return undefined;
    }
    const at = typeof more === 'number' ? more : place({ ...more, set: each(more.set, change) });
    books.set(value, { book: value, at, count });
    return at;
  }
  function walk(value: unknown): unknown {
    const shelf = isbook(value) ? shelve(value, walk) : undefined;
    if (shelf !== undefined) {
      return { [sign]: [word, shelf] };
    }
    if (Array.isArray(value)) {
      const parts: readonly unknown[] = value;
      const known = parts.length > 0 && parts.every((part) => ispiece(part));
      return known ? { [sign]: parts.map((part) => place(part)) } : parts.map((part) => walk(part));
    }
    if (ispiece(value)) {
      return { [sign]: place(value) };
    }
    return isbag(value) ? each(value, walk) : value;
  }
  return { state: walk(whole), fresh: [...fresh.keys()], books: [...books.values()] };
}

/** How {@link unpack} finds what was saved. */
export type Found = {
  /** Reads the piece with a number. */
  readonly find: (at: number) => object;
  /** Called with each book and the number of what was added last. */
  readonly shelve: (parts: Book, at: number) => void;
};

/**
 * Puts the finished pieces back.
 *
 * @param state - What {@link pack} returned.
 * @param found - How to find the pieces.
 * @param found.find - Reads the piece with a number.
 * @param found.shelve - Called with each book and the number of what was added last.
 * @returns The progress as it was.
 */
export function unpack(state: unknown, { find, shelve }: Found): unknown {
  // From the newest addition to the oldest, so that only what still counts is read.
  function open(last: number, change: (part: unknown) => unknown): Book {
    const seen = new Map<string, { readonly value: unknown } | undefined>();
    let list = false;
    for (let at: number | undefined = last; at !== undefined;) {
      const more = find(at);
      if (!isnews(more)) {
        throw new Error('The saved progress of a run is damaged');
      }
      for (const key of more.gone ?? []) {
        seen.set(key, seen.get(key));
      }
      for (const [key, value] of Object.entries(more.set)) {
        if (!seen.has(key)) {
          seen.set(key, { value: change(value) });
        }
      }
      list = more.list === true;
      at = more.back;
    }
    const parts: Book = list ? [] : {};
    for (const [key, part] of [...seen].toReversed()) {
      if (part) {
        Reflect.set(parts, key, part.value);
      }
    }
    shelve(parts, last);
    return parts;
  }
  function walk(value: unknown): unknown {
    if (Array.isArray(value)) {
      return value.map((part: unknown) => walk(part));
    }
    if (!isbag(value)) {
      return value;
    }
    const at = value[sign];
    if (Array.isArray(at)) {
      return at[0] === word
        ? open(Number(at[1]), walk)
        : at.map((part: unknown) => find(Number(part)));
    }
    return typeof at === 'number' ? find(at) : each(value, walk);
  }
  return walk(state);
}

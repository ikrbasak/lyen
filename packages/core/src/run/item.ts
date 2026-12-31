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
// for a list of pieces and holds all their numbers.
const sign = '#';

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
};

/**
 * Replaces each finished piece by its number, so that only new ones are written.
 *
 * @param whole - The progress of a run.
 * @param next - The number of the first new piece.
 * @param find - Reads the number of a piece that was saved before.
 * @returns What to write.
 */
export function pack(
  whole: unknown,
  next: number,
  find: (piece: object) => number | undefined,
): Packed {
  const fresh = new Map<object, number>();
  function place(piece: object): number {
    const at = find(piece) ?? fresh.get(piece) ?? next + fresh.size;
    if (at === next + fresh.size) {
      fresh.set(piece, at);
    }
    return at;
  }
  function walk(value: unknown): unknown {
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
  return { state: walk(whole), fresh: [...fresh.keys()] };
}

/**
 * Puts the finished pieces back.
 *
 * @param state - What {@link pack} returned.
 * @param find - Reads the piece with a number.
 * @returns The progress as it was.
 */
export function unpack(state: unknown, find: (at: number) => unknown): unknown {
  function walk(value: unknown): unknown {
    if (Array.isArray(value)) {
      return value.map((part: unknown) => walk(part));
    }
    if (!isbag(value)) {
      return value;
    }
    const at = value[sign];
    if (Array.isArray(at)) {
      return at.map((part: unknown) => find(Number(part)));
    }
    return typeof at === 'number' ? find(at) : each(value, walk);
  }
  return walk(state);
}

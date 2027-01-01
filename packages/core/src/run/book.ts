/** A record or a list of progress that grows, such as the results of a graph by position. */
export type Book<TPart = unknown> = Record<string, TPart> | TPart[];

// Where a book was saved last.
type Place = { readonly run: string; readonly at: number };

type Log = {
  /** Keys that were written or removed since then. One can be there twice. */
  changes: string[];
  saved: Place | undefined;
};

// Kept beside the books, so that these stay plain data for everyone else.
const logs = new WeakMap<object, Log>();

/** What is new in a book. */
export type News = {
  /** The number of the piece that this is added to. Without it, this is the whole book. */
  readonly back?: number;
  readonly set: Readonly<Record<string, unknown>>;
  readonly gone?: readonly string[];
  /** Whether the book is a list. */
  readonly list?: boolean;
};

export function isbook(value: unknown): value is object {
  return typeof value === 'object' && value !== null && logs.has(value);
}

export function isnews(value: unknown): value is News {
  return typeof value === 'object' && value !== null && 'set' in value;
}

/**
 * Makes an object whose changes are saved one by one. Saving all of it each
 * time it grows would take longer with every part. Change it only with {@link put}.
 *
 * @param parts - A new object, which nothing else uses.
 * @param from - The book that `parts` is a copy of, if it is one.
 * @returns The same object.
 */
export function book<TBook extends Book>(parts: TBook, from?: object): TBook {
  const old = from && logs.get(from);
  logs.set(parts, { changes: [...(old?.changes ?? [])], saved: old?.saved });
  return parts;
}

/**
 * Changes one part of a book.
 *
 * @param parts - The book.
 * @param key - Which part. A list must not get any gaps.
 * @param value - The part. Without it, the one that is there is removed.
 */
export function put<TPart>(parts: Book<TPart>, key: number, value?: TPart): void {
  const name = String(key);
  if (value === undefined) {
    Reflect.deleteProperty(parts, name);
  } else {
    Reflect.set(parts, name, value);
  }
  logs.get(parts)?.changes.push(name);
}

/**
 * Finds what to write of a book.
 *
 * @param parts - The book.
 * @param run - The run it is saved for.
 * @returns What is new, or the number of the piece that has all of it. Nothing if it is new and empty.
 */
export function news(parts: object, run: string): News | number | undefined {
  const { saved, changes: names } = logs.get(parts) ?? { saved: undefined, changes: [] };
  const list = Array.isArray(parts) && { list: true };
  if (saved?.run !== run) {
    const empty = Object.keys(parts).length === 0;
    return empty ? undefined : { set: { ...parts }, ...list };
  }
  if (names.length === 0) {
    return saved.at;
  }
  const keys = [...new Set(names)];
  const set = Object.fromEntries(
    keys.flatMap((key) => (key in parts ? [[key, Reflect.get(parts, key)]] : [])),
  );
  const gone = keys.filter((key) => !(key in parts));
  return { back: saved.at, set, ...(gone.length > 0 && { gone }), ...list };
}

/**
 * Notes that a book was saved. It may have changed again in the meantime.
 *
 * @param parts - The book.
 * @param place - Where it was saved.
 * @param count - How many changes it had then.
 */
export function kept(parts: object, place: Place, count: number): void {
  const log = logs.get(parts);
  log?.changes.splice(0, count);
  logs.set(parts, { changes: log?.changes ?? [], saved: place });
}

// How many changes of a book are not saved.
export function changes(parts: object): number {
  return logs.get(parts)?.changes.length ?? 0;
}

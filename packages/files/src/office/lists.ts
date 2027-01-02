import type { Writer } from '#src/markdown';

/** Where a paragraph is in a list. */
export type Place = {
  readonly level: number;
  /** Its number, or `undefined` for a point. */
  readonly count: number | undefined;
};

/** Opens and closes lists, because office files only say for each paragraph how deep it is. */
export type Lists = {
  /** Begins a paragraph in a list, or outside of all without a place. */
  set(place?: Place): void;
};

export function createLists(writer: Writer): Lists {
  const open: boolean[] = [];

  function leave(depth: number): void {
    for (const ordered of open.splice(depth).toReversed()) {
      writer.list(false, ordered);
    }
  }

  const lists: Lists = {
    set: (place) => {
      const depth = place ? place.level + 1 : 0;
      const ordered = place?.count !== undefined;
      leave(depth);
      if (open.length === depth && open.at(-1) !== ordered) {
        leave(Math.max(0, depth - 1));
      }
      for (let level = open.length; level < depth; level += 1) {
        open.push(ordered);
        writer.list(true, ordered);
      }
      if (place) {
        writer.item(place.count);
      }
    },
  };
  return lists;
}

import type { Message } from '#src/agent/message';
import { item, pack, unpack } from '#src/run/item';
import type { Store, Entry as Stored } from '#src/service/store';

const cfg = { turn: 15, count: 9 } as const;

type Entry = {
  /** Pieces that this and later entries refer to by number. */
  readonly items: readonly unknown[];
  /** The number of the first one. */
  readonly first: number;
  readonly state?: unknown;
  /** Nudges that were not read yet. */
  readonly inbox: readonly Message[];
};

/** The progress of a run as it was last saved. */
export type Reached = {
  readonly state: unknown;
  readonly inbox: readonly Message[];
  /** The key of the entry it is from. */
  readonly last: string;
  /** The number of the next new piece. */
  readonly next: number;
};

/** Where a run goes on. */
export type Start = {
  readonly id: string;
  /** Entries from before this turn belong to an earlier run with the same id. */
  readonly from: string;
} & Pick<Reached, 'last' | 'next'>;

/** Adds an entry, and returns its key. Writes must not overlap. */
export type Write = (state: unknown, inbox: readonly Message[]) => Promise<string>;

/** The progress of all runs. Each save adds an entry with only what is new. */
export type Progress = {
  read(id: string): Promise<(from: string) => Reached | undefined>;
  /** Reads all states that were saved, oldest first. */
  history(id: string, from: string): Promise<readonly unknown[]>;
  open(start: Start): Write;
  clear(id: string): Promise<void>;
};

function isentry(value: unknown): value is Entry {
  return typeof value === 'object' && value !== null && 'items' in value && 'first' in value;
}

function folder(id: string): string {
  return `log/${encodeURIComponent(id)}/`;
}

const clock = { last: 0 };

/**
 * Gives a time that sorts as text. Each time a run goes on, it writes under a
 * later one, so a process that was replaced cannot disturb the new one.
 *
 * @param after - A turn, or the key of an entry, that the new one must follow.
 * @returns A turn that this process gives only once.
 */
export function turnof(after = '0'): string {
  const old = Number(after.split('/')[0]);
  clock.last = Math.max(Date.now(), old + 1, clock.last + 1);
  return String(clock.last).padStart(cfg.turn, '0');
}

// The pieces by number. A process that was replaced may have used the same
// numbers as the new one, but its entries sort before, so the new one wins.
function pieces(entries: readonly Entry[]): ReadonlyMap<number, unknown> {
  return new Map(
    entries.flatMap(({ first, items }) =>
      items.map((piece, at): readonly [number, unknown] => [first + at, piece]),
    ),
  );
}

type Part = {
  readonly id: string;
  readonly from: string;
  /** Whether to restore every entry instead of only the last. */
  readonly whole: boolean;
};

export function progress(store: Store): Progress {
  // The numbers of saved pieces. They count only for the run they are from.
  const known = new WeakMap<object, { readonly run: string; readonly at: number }>();

  function restore({ id, from, whole }: Part, list: readonly Stored[]): readonly Reached[] {
    const entries = list.flatMap(({ key, value }) => {
      const last = key.slice(folder(id).length);
      return isentry(value) && last > from ? [{ ...value, last }] : [];
    });
    const all = pieces(entries);
    function find(at: number): object {
      const piece = all.get(at);
      if (typeof piece !== 'object' || piece === null) {
        throw new Error(`The saved progress of run ${id} is incomplete`);
      }
      known.set(item(piece), { run: from + id, at });
      return piece;
    }
    return (whole ? entries : entries.slice(-1)).map(({ state, inbox, last, first, items }) => ({
      state: unpack(state, find),
      inbox,
      last,
      next: first + items.length,
    }));
  }

  const res: Progress = {
    read: async (id) => {
      const list = await store.list(folder(id));
      return (from) => restore({ id, from, whole: false }, list)[0];
    },
    history: async (id, from) => {
      const list = await store.list(folder(id));
      return restore({ id, from, whole: true }, list).map(({ state }) => state);
    },
    open: ({ id, from, last, next: first }) => {
      const run = from + id;
      const turn = turnof(last > from ? last : from);
      let count = 0;
      let next = first;
      function find(piece: object): number | undefined {
        const old = known.get(piece);
        return old?.run === run ? old.at : undefined;
      }
      return async (state, inbox) => {
        const key = `${turn}/${String(count).padStart(cfg.count, '0')}`;
        const { state: rest, fresh } = pack(state, next, find);
        const entry: Entry = { items: fresh, first: next, state: rest, inbox };
        await store.set(folder(id) + key, entry);
        // Only now, because a write that failed must be repeated.
        for (const [at, piece] of fresh.entries()) {
          known.set(piece, { run, at: next + at });
        }
        count += 1;
        next += fresh.length;
        return key;
      };
    },
    clear: async (id) => store.clear(folder(id)),
  };
  return res;
}

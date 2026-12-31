import type { Event } from '#src/run/scope';

// How many entries to keep. Pieces of one text count as one.
const max = 10_000;

/** How an active run ended. */
export type Outcome =
  | { readonly ok: true; readonly data: unknown }
  | { readonly ok: false; readonly error: unknown };

type Hear = (event: Event) => void;

/** Where a run was when it last started. */
export type Begun = { readonly input: unknown; readonly state: unknown };

/** What has happened in an active run, for those who join late. */
export type Tape = {
  readonly begun: Begun;
  readonly push: Hear;
  /** Calls `hear` with what has happened, unless `live`, and then with all that follows. Returns a function that ends it. */
  readonly play: (hear: Hear, live?: boolean) => () => void;
  readonly end: (outcome: Outcome) => void;
  readonly ended: Promise<Outcome>;
};

type Text = { text: string } & Extract<Event, { readonly type: 'text' | 'reasoning' }>;

function istext(event: Event): event is Text {
  return event.type === 'text' || event.type === 'reasoning';
}

export function createTape(begun: Begun): Tape {
  const items: Event[] = [];
  const all = new Set<Hear>();
  const { promise: ended, resolve } = Promise.withResolvers<Outcome>();

  function note(event: Event): void {
    const last = items.at(-1);
    if (!istext(event)) {
      items.push(event);
    } else if (last?.type === event.type && istext(last) && last.message === event.message) {
      last.text += event.text;
    } else {
      // A copy, since it grows.
      items.push({ ...event });
    }
    if (items.length > max) {
      items.shift();
    }
  }

  const res: Tape = {
    begun,
    push: (event) => {
      note(event);
      for (const hear of all) {
        hear(event);
      }
    },
    play: (hear, live = false) => {
      for (const event of live ? [] : items) {
        hear({ ...event });
      }
      // Wrapped, so that the same function can listen twice.
      const own: Hear = (event) => {
        hear(event);
      };
      all.add(own);
      return () => {
        all.delete(own);
      };
    },
    end: resolve,
    ended,
  };
  return res;
}

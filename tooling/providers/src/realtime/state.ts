import { need, words } from '#src/json';
import type { Json } from '#src/json';

/** What the model says to one `response.create`. */
export type Spoken = {
  /** Each word is a piece of its own, and a tenth of a second long. */
  readonly say?: string;
  /** What it says before that, as a message of its own, for example before it calls a tool. */
  readonly first?: string;
  readonly call?: string;
  readonly input?: Json;
  /** Waits for a cancel after so many words. */
  readonly hold?: number;
  /** Ends without success, with this message. */
  readonly fail?: string;
};

/** Something in the conversation of a session. */
export type Item = {
  readonly id: string;
  readonly kind: 'system' | 'user' | 'assistant' | 'function_call' | 'function_call_output';
  /** Its text, or the id of a call. Empty if it was cut or is only sound. */
  text: string;
  /** How long its sound is, if it has one. */
  ms: number | undefined;
};

/** An answer that the model is giving. */
export type Running = {
  readonly id: string;
  cancelled: boolean;
  readonly stop: PromiseWithResolvers<boolean>;
};

/** What the server of one session knows. */
export type State = {
  readonly items: Item[];
  readonly hears: (string | undefined)[];
  readonly answers: Spoken[];
  readonly send: (event: Json) => void;
  readonly id: (prefix: string) => string;
  /** The id of what the person is saying. */
  speech: string | undefined;
  /** How much sound waits in the buffer. */
  bytes: number;
  /** Whether the client says itself when a turn is over. */
  manual: boolean;
  running: Running | undefined;
  /** Whether the model has made a sound. */
  spoke: boolean;
};

export const cfg = {
  /** How long the sound of a word is. */
  piece: 100,
  /** Bytes in a millisecond. */
  bytes: 48,
  usage: { input: 20, output: 10, cached: 5 },
} as const;

export function create(
  hears: State['hears'],
  answers: readonly Spoken[],
  send: State['send'],
): State {
  const count = { ids: 0 };
  function id(prefix: string): string {
    count.ids += 1;
    return `${prefix}_${count.ids}`;
  }
  return {
    items: [],
    hears,
    answers: [...answers],
    id,
    send: (event) => {
      send({ event_id: id('event'), ...event });
    },
    speech: undefined,
    bytes: 0,
    manual: false,
    running: undefined,
    spoke: false,
  };
}

export function add({ items, send }: State, item: Item, at?: number): void {
  const place = at ?? items.length;
  const before = items[place - 1]?.id ?? null;
  items.splice(place, 0, item);
  for (const type of ['conversation.item.added', 'conversation.item.done']) {
    send({ type, previous_item_id: before, item: { id: item.id, type: item.kind } });
  }
}

export function find({ items }: State, value: unknown, what: string): number {
  const name = words(value, 'item_id');
  const at = items.findIndex((item) => item.id === name);
  need(at !== -1, `Error ${what} item: the item with id '${name}' does not exist.`, {
    at: 'item_id',
    code: `item_${what}_invalid_item_id`,
  });
  return at;
}

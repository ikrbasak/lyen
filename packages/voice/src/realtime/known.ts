import type { Line } from '#src/realtime/lines';
import type { Json } from '#src/realtime/wire';

type Item = {
  readonly id: string;
  /** What it says. Not known while the person or the model still says it. */
  key: string | undefined;
};

/** What the server has in the conversation. */
export type Known = {
  /** Notes an item that the server has made. */
  readonly add: (id: string, after: unknown) => void;
  /** Notes what an item says. */
  readonly name: (id: string, key: string) => void;
  /** Notes that the server has refused an item, by the id of the event. */
  readonly refuse: (event: string) => void;
  /** Changes the conversation into another one. Items that nobody knows yet stay. */
  readonly become: (lines: readonly Line[]) => void;
};

/**
 * Keeps track of the conversation that the server has.
 *
 * @param send - Sends an event to the server.
 * @returns The conversation.
 */
export function known(send: (event: Json) => void): Known {
  const items: Item[] = [];
  const now = { count: 0 };

  // Takes out what is no longer said, from one place to another. Returns what has stayed.
  function clear(from: number, to: number): readonly Item[] {
    const old = items.slice(from, to);
    for (const { id, key } of old) {
      if (key !== undefined) {
        send({ type: 'conversation.item.delete', event_id: `delete_${id}`, item_id: id });
      }
    }
    const kept = old.filter(({ key }) => key === undefined);
    items.splice(from, old.length, ...kept);
    return kept;
  }
  function create({ key, item }: Line, at: number): void {
    now.count += 1;
    const id = `lyen_${now.count}`;
    send({
      type: 'conversation.item.create',
      event_id: `create_${id}`,
      previous_item_id: items[at - 1]?.id ?? 'root',
      item: { id, ...item },
    });
    items.splice(at, 0, { id, key });
  }

  function find(key: string, from: number): number {
    return items.findIndex((item, at) => at >= from && item.key === key);
  }

  const res: Known = {
    add: (id, after) => {
      if (!items.some((item) => item.id === id)) {
        const before = items.findIndex((item) => item.id === after);
        items.splice(before === -1 ? items.length : before + 1, 0, { id, key: undefined });
      }
    },
    name: (id, key) => {
      const item = items.find((one) => one.id === id);
      if (item) {
        item.key = key;
      }
    },
    refuse: (event) => {
      const at = items.findIndex(({ id }) => event === `create_${id}`);
      items.splice(at, at === -1 ? 0 : 1);
    },
    become: (lines) => {
      let at = 0;
      for (const line of lines) {
        const same = find(line.key, at);
        if (same === -1) {
          create(line, at);
        } else {
          at += clear(at, same).length;
        }
        at += 1;
      }
      clear(at, items.length);
    },
  };
  return res;
}

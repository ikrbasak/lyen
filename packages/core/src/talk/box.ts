import type { Turns } from '#src/agent/prompt';
import { turnof } from '#src/run/progress';
import type { Store } from '#src/service/store';
import type { Busy } from '#src/talk/types';
import type { Tags } from '#src/service/trace';
import type { Bag } from '#src/tool/exec';

const cfg = { digits: 15 } as const;

/** Which messages a run may read. */
export type Part = {
  readonly thread: string;
  /** Stands for the agent, the user and the context, which must be the same. */
  readonly who: string;
};

/** A message that no run has read yet. */
export type Note = {
  readonly id: string;
  /** Whether the caller chose the id. */
  readonly own: boolean;
  readonly who: string;
  /** The key of the agent. */
  readonly name: string;
  readonly input: Turns;
  readonly context: Bag | undefined;
  /** Labels for the traces of the run that it starts. */
  readonly tags?: Tags | undefined;
  readonly busy: Busy;
  /** When a run for it may start. */
  readonly from: number;
};

/** A note with its key. Keys sort in the order the messages were said. */
export type Slip = { readonly key: string } & Note;

// What is known about an id that the caller chose.
type Seen = {
  /** Where the message is, until a run has read it. */
  readonly key: string;
  readonly time: number;
  readonly done: boolean;
};

export function talkof(thread: string): string {
  return `talk/${encodeURIComponent(thread)}/`;
}

export function pad(value: number): string {
  return String(value).padStart(cfg.digits, '0');
}

function boxof(thread: string): string {
  return `${talkof(thread)}in/`;
}

// Whether a key holds what is known about an id that a caller chose.
export function isseenkey(key: string): boolean {
  return /^talk\/[^/]*\/seen\//u.test(key);
}

function seenkey(thread: string, id: string): string {
  return `${talkof(thread)}seen/${encodeURIComponent(id)}`;
}

function isnote(value: unknown): value is Note {
  return typeof value === 'object' && value !== null && 'who' in value && 'busy' in value;
}

export function isseen(value: unknown): value is Seen {
  return typeof value === 'object' && value !== null && 'done' in value && 'key' in value;
}

export async function readnote(store: Store, key: string): Promise<Slip | undefined> {
  const value = await store.get(key);
  return isnote(value) ? { ...value, key } : undefined;
}

// All messages that wait, in order.
export async function slips(store: Store, thread: string): Promise<readonly Slip[]> {
  const list = await store.list(boxof(thread));
  return list.flatMap(({ key, value }) => (isnote(value) ? [{ ...value, key }] : []));
}

/**
 * Saves a message, unless it has been handled before.
 *
 * @param store - Shared by all processes.
 * @param thread - The conversation.
 * @param note - The message.
 */
export async function post(store: Store, thread: string, note: Note): Promise<void> {
  const { id, own } = note;
  const box = boxof(thread);
  // Taken at once, so that calls that were not awaited keep the order too.
  const turn = turnof();
  const [last] = await store.list(box, { last: 1 });
  // After every message that is there, even if another process has a faster clock.
  const time = Math.max(Number(turn), Number(last?.key.slice(box.length).split('/')[0] ?? 0) + 1);
  const key = `${box}${pad(time)}/${turn}/${encodeURIComponent(id)}`;
  const seen: Seen = { key, time: Date.now(), done: false };
  if (!own || (await store.add(seenkey(thread, id), seen))) {
    await store.set(key, note);
    return;
  }
  const old = await store.get(seenkey(thread, id));
  // Whoever said it first may not have got further than that.
  if (isseen(old) && !old.done) {
    await store.set(old.key, note);
  }
}

// Removes a message that a run has saved. The id counts as handled first, so a
// message that is written again meanwhile is known to be old.
export async function remove(store: Store, thread: string, slip: Slip): Promise<void> {
  const { key, id, own } = slip;
  if (own) {
    await store.set(seenkey(thread, id), { key, time: Date.now(), done: true } satisfies Seen);
  }
  await store.delete(key);
}

async function handled(store: Store, thread: string, { id, own }: Slip): Promise<boolean> {
  const seen = own ? await store.get(seenkey(thread, id)) : undefined;
  return isseen(seen) && seen.done;
}

// The messages that wait, without those that were written again after they were handled.
export async function waiting(store: Store, thread: string): Promise<readonly Slip[]> {
  const fresh: Slip[] = [];
  for (const slip of await slips(store, thread)) {
    if (await handled(store, thread, slip)) {
      await store.delete(slip.key);
    } else {
      fresh.push(slip);
    }
  }
  return fresh;
}

/** What a run finds when it looks for messages. */
export type Found = {
  /** What it may read now, in order. */
  readonly list: readonly Slip[];
  /** Whether one of them interrupts what it does. */
  readonly cut: boolean;
  /** Those that it has read before. */
  readonly old: readonly Slip[];
};

/**
 * Looks for messages that an active run may read.
 *
 * @param store - Shared by all processes.
 * @param part - Which ones it may read.
 * @param known - The ids of those that it has read.
 * @returns The first ones that wait, up to one that must have a run of its own.
 */
export async function look(store: Store, part: Part, known: ReadonlySet<string>): Promise<Found> {
  const { thread, who } = part;
  const all = await waiting(store, thread);
  const fresh = all.filter(({ id }) => !known.has(id));
  const other = fresh.findIndex((slip) => slip.who !== who);
  const mine = other === -1 ? fresh : fresh.slice(0, other);
  const stop = mine.findLastIndex(({ busy }) => busy === 'stop');
  const end = mine.findIndex(({ busy }, at) => at > stop && busy === 'wait');
  return {
    list: end === -1 ? mine : mine.slice(0, end),
    cut: stop !== -1,
    old: all.filter(({ id }) => known.has(id)),
  };
}

// Leaves messages to a separate run, for example because a guard refused them.
export async function defer(store: Store, list: readonly Slip[]): Promise<void> {
  for (const { key, ...note } of list) {
    await store.set(key, { ...note, busy: 'wait' } satisfies Note);
  }
}

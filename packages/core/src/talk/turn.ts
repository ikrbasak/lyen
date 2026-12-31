import type { Row } from '#src/run/record';
import type { Store } from '#src/service/store';
import { pad, readnote, remove, talkof } from '#src/talk/box';
import type { Slip } from '#src/talk/box';

/**
 * A run that a conversation has had. They are numbered, and a store lets only
 * one process add each number, so there is never more than one active run.
 */
export type Turn = {
  readonly at: number;
  readonly run: string;
  /** Where the message is that it was started for. */
  readonly key?: string | undefined;
  readonly time: number;
};

function turnkey(thread: string, at?: number): string {
  return `${talkof(thread)}turn/${at === undefined ? '' : pad(at)}`;
}

// Holds which record of the run has begun. Without it, a run that is not saved
// was never queued, because a process ended in between.
function begunkey(thread: string, at: number): string {
  return `${talkof(thread)}begun/${pad(at)}`;
}

const ended = new Set<Row['status']>(['failed', 'stopped']);

export function isturn(value: unknown): value is Turn {
  return typeof value === 'object' && value !== null && 'at' in value && 'run' in value;
}

export async function latest(store: Store, thread: string): Promise<Turn | undefined> {
  const [last] = await store.list(turnkey(thread), { last: 1 });
  return isturn(last?.value) ? last.value : undefined;
}

/**
 * Tries to add the next run of a conversation.
 *
 * @param store - Shared by all processes.
 * @param thread - The conversation.
 * @param old - Its last run, which must be over.
 * @param next - The run, and the message it is for.
 * @returns The turn, or nothing if another process was faster.
 */
export async function claim(
  store: Store,
  thread: string,
  old: Turn | undefined,
  next: Pick<Turn, 'run' | 'key'>,
): Promise<Turn | undefined> {
  const turn: Turn = { ...next, at: (old?.at ?? -1) + 1, time: Date.now() };
  const key = turnkey(thread, turn.at);
  if (!(await store.add(key, turn))) {
    return undefined;
  }
  const last = await latest(store, thread);
  if (last && last.at > turn.at) {
    // This process was so slow that the number was used and removed meanwhile.
    await store.delete(key);
    return undefined;
  }
  if (old) {
    // The last one always stays, so that a number is not used again.
    await store.delete(begunkey(thread, old.at));
    await store.delete(turnkey(thread, old.at));
  }
  return turn;
}

export async function begun(store: Store, thread: string, { at }: Turn): Promise<boolean> {
  return (await store.get(begunkey(thread, at))) !== undefined;
}

export async function slipof(store: Store, { key }: Turn): Promise<Slip | undefined> {
  return key === undefined ? undefined : readnote(store, key);
}

/**
 * Notes that a run has begun, and that its message needs no other one.
 *
 * @param store - Shared by all processes.
 * @param thread - The conversation.
 * @param turn - The run.
 * @param from - Tells apart two records of the same run.
 * @returns False if another record of it has begun, so that this one must not.
 */
export async function begin(
  store: Store,
  thread: string,
  turn: Turn,
  from: string,
): Promise<boolean> {
  const key = begunkey(thread, turn.at);
  if (!(await store.add(key, from)) && (await store.get(key)) !== from) {
    return false;
  }
  const slip = await slipof(store, turn);
  await (slip && remove(store, thread, slip));
  return true;
}

// Whether a run is active or will go on by itself. One that has just failed is
// too, until it is decided whether it gets another try.
export function alive({ status, until }: Row): boolean {
  return until !== undefined || !ended.has(status);
}

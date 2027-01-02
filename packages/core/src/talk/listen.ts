import type { Message } from '#src/agent/message';
import type { Threads } from '#src/memory/threads';
import type { Follower } from '#src/run/relay';
import type { Row, Saved } from '#src/run/record';
import { feed } from '#src/run/stream';
import type { Outcome } from '#src/run/tape';
import type { Tracker } from '#src/run/track';
import { channel } from '#src/talk/mail';
import { owned } from '#src/talk/owner';
import { begun, latest } from '#src/talk/turn';
import type { Turn } from '#src/talk/turn';
import type { Heard, ListenOptions, Talking } from '#src/talk/types';
import { whole } from '#src/talk/whole';
import { attach } from '#src/worker/follow';
import type { Hub } from '#src/worker/hub';
import { halted } from '#src/worker/result';
import { watch } from '#src/worker/watch';

const cfg = { last: 20 } as const;

type Ear = {
  readonly hub: Hub;
  readonly tape: Tracker['tape'];
  readonly threads: Pick<Threads, 'turns'>;
  readonly thread: string;
  readonly push: (heard: Heard) => void;
  readonly signal: AbortSignal;
  /** How many messages of each run were told. */
  readonly told: Map<string, number>;
  /** The runs that have an answer. */
  readonly over: Set<string>;
};

// Tells the messages that a run has had, without those that were told before.
function tell({ push, told }: Ear, run: string, all: readonly Message[]): void {
  const old = told.get(run) ?? 0;
  for (const message of all.slice(old)) {
    push({ type: 'message', run, message });
  }
  told.set(run, Math.max(all.length, old));
}

function finish({ push, told, over }: Ear, run: string): void {
  over.add(run);
  // One that was dropped before anyone heard of it is no news.
  if (told.has(run)) {
    push({ type: 'ended', run });
  }
}

// Waits until something has changed since a run was read. One that is at work
// where it cannot be heard is looked at again and again.
async function change({ hub, signal }: Ear, { id, status, time, until }: Row): Promise<void> {
  const now = { looks: 0 };
  await watch(hub, id, {
    signal,
    look: async () => {
      const row = await hub.saved.peek(id);
      now.looks += 1;
      const same = row?.status === status && row.time === time && row.until === until;
      return !same || (status === 'running' && now.looks > 1) || undefined;
    },
  });
}

// Tells how a run stands that is not at work, or that cannot be heard. Returns whether it is over.
function stand(ear: Ear, run: Saved, outcome: Outcome | false): boolean {
  const { push, told } = ear;
  const { id, status, question, time, until } = run;
  const all = whole(run);
  if (outcome === false) {
    tell(ear, id, all);
  }
  // Otherwise its events have told them.
  told.set(id, all.length);
  if (status === 'paused') {
    push({ type: 'paused', run: id, question, time, until });
    return false;
  }
  const error = halted(run);
  if (error) {
    push({ type: 'ended', run: id, error: run.error ?? error.message });
  }
  return error !== undefined;
}

// Tells what happens in one run, until it is over.
async function follow(ear: Ear, id: string): Promise<void> {
  const { hub, threads, thread, push, signal, over } = ear;
  const { saved, events } = hub;
  const seen = new Set<string>();
  while (!over.has(id)) {
    const known = await saved.peek(id);
    const name = known?.name ?? '';
    const follower = {
      id,
      name,
      seen,
      signal,
      begun: (run): void => {
        tell(ear, id, whole(run));
      },
      push: (event): void => {
        push({ ...event, run: id });
      },
    } satisfies Follower;
    const outcome = await attach(events, ear.tape(name, id), follower, async () => {
      const row = await saved.peek(id);
      return row?.status === 'running';
    });
    signal.throwIfAborted();
    const ok = outcome !== false && outcome.ok;
    const run = ok ? undefined : await saved.read(id);
    if (run) {
      if (stand(ear, run, outcome)) {
        return;
      }
      await change(ear, run);
    } else {
      const turns = ok ? [] : await threads.turns(thread, { last: cfg.last });
      tell(ear, id, turns.findLast((turn) => turn.run === id)?.messages ?? []);
      finish(ear, id);
    }
  }
}

// Tells the turns that have an answer, from a time on. Returns when the last one began.
async function recall(ear: Ear, last: number, after = 0): Promise<number> {
  const { threads, thread, told, over } = ear;
  // One is always read, to know from where on turns are new.
  const turns = await threads.turns(thread, { last: Math.max(last, 1) });
  const fresh = turns.slice(turns.length - Math.min(last, turns.length));
  for (const { run, messages } of fresh.filter(
    (turn) => turn.time > after && !told.has(turn.run),
  )) {
    tell(ear, run, messages);
    finish(ear, run);
  }
  for (const { run } of turns) {
    // Those not asked for are history too.
    over.add(run);
  }
  return turns.at(-1)?.time ?? after;
}

// Whether a run was saved. A process notes the next run of a conversation first, and one that is only
// noted looks like one that is over.
async function ready({ hub, thread }: Ear, turn: Turn): Promise<boolean> {
  const row = await hub.saved.peek(turn.run);
  return row !== undefined || begun(hub.store, thread, turn);
}

async function walk(ear: Ear, last: number): Promise<void> {
  const { hub, thread, signal } = ear;
  // Read first, so that a run that ends now is in what is recalled.
  const newest = await latest(hub.store, thread);
  let turn = newest && (await ready(ear, newest)) ? newest : undefined;
  const from = await recall(ear, last);
  // One that is not saved yet is still to come.
  let at = turn?.at ?? (newest?.at ?? 0) - 1;
  for (;;) {
    await (turn && follow(ear, turn.run));
    const old = at;
    turn = await watch(hub, channel(thread), {
      signal,
      look: async () => {
        const next = await latest(hub.store, thread);
        return next && next.at > old && (await ready(ear, next)) ? next : undefined;
      },
    });
    ({ at } = turn);
    const missed = at - old - 1;
    if (missed > 0) {
      // Those that came and went in between, and maybe the new one.
      await recall(ear, missed + 1, from);
    }
  }
}

// Follows a conversation from run to run, until nobody listens any more.
export async function* listen(
  hub: Hub,
  tape: Tracker['tape'],
  name: string,
  { last = cfg.last, signal, ...talking }: ListenOptions & Talking,
): AsyncGenerator<Heard> {
  const threads = await owned(hub, name, talking);
  const { events, push, close } = feed<Heard>();
  const left = new AbortController();
  const ends = AbortSignal.any([left.signal, ...(signal ? [signal] : [])]);
  const { thread } = talking;
  const ear: Ear = {
    hub,
    tape,
    threads,
    thread,
    push,
    signal: ends,
    told: new Map(),
    over: new Set(),
  };
  async function work(): Promise<void> {
    try {
      await walk(ear, last);
    } catch (error) {
      if (!ends.aborted) {
        throw error;
      }
    } finally {
      close();
    }
  }
  const done = work();
  // It is awaited below, unless the reader leaves before.
  void Promise.allSettled([done]);
  try {
    yield* events;
    await done;
  } finally {
    left.abort();
  }
}

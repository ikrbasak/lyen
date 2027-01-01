import { setTimeout } from 'node:timers/promises';
import type { Known } from '#src/client/card';
import { ConnectionError, RemoteError, broken } from '#src/client/error';
import type { ClientOptions, Update } from '#src/client/options';
import { call, stream } from '#src/client/rpc';
import { rests, track } from '#src/client/track';
import type { Snap, Track } from '#src/client/track';
import type { Data } from '#src/data';

const cfg = { poll: 2000, tries: 5, grow: 2, last: 30_000 } as const;

/** An agent, and for whom it is asked. */
export type Peer = {
  readonly opts: ClientOptions;
  readonly known: Known;
  readonly emit: (update: Update) => void;
  readonly signal: AbortSignal | undefined;
};

/** What an agent goes on sending, with what it has sent so far. */
export type Live = { readonly events: AsyncGenerator<Data, void>; readonly track: Track };

/** A task that the agent has taken. */
export type Taken = { readonly snap: Snap; readonly live?: Live };

async function close(events: AsyncGenerator<Data, void>): Promise<void> {
  await Promise.allSettled([events.return()]);
}

// Sends a message, and returns as soon as the agent says which task it is for.
export async function send(peer: Peer, message: Data): Promise<Taken> {
  const { opts, known, emit, signal } = peer;
  const so = track(opts.id, emit);
  if (!known.streams) {
    const params = { message, configuration: { returnImmediately: true } };
    so.add(await call(opts, known.to, { method: 'SendMessage', params, signal }));
  }
  const events =
    known.streams &&
    (await stream(opts, known.to, { method: 'SendStreamingMessage', params: { message }, signal }));
  if (events !== false) {
    const first = await events.next();
    if (first.done !== true) {
      so.add(first.value);
    }
  }
  const seen = so.snap();
  if (!seen) {
    throw broken(opts.id, 'The agent sent nothing');
  }
  // Without the task itself, what it made before is missing, so it has to be read.
  const snap: Snap = so.whole() ? seen : { ...seen, state: 'working' };
  return { snap, ...(events !== false && { live: { events, track: so } }) };
}

/** What to wait for. */
export type Wait = {
  readonly task: string;
  readonly live: Live | undefined;
  /** The mark of a question that has been answered. The agent may not have noticed yet. */
  readonly old: string | undefined;
};

// Whether there is something new to do on this side.
export function fits(snap: Snap | undefined, old: string | undefined): snap is Snap {
  return snap !== undefined && rests(snap) && (old === undefined || snap.mark !== old);
}

// Reads on until the task rests or the connection ends.
async function listen({ events, track: so }: Live, old?: string): Promise<Snap | undefined> {
  try {
    while (!fits(so.snap(), old)) {
      const next = await events.next();
      if (next.done === true) {
        break;
      }
      so.add(next.value);
    }
  } finally {
    await close(events);
  }
  const snap = so.snap();
  // Without the task itself, something that came before could be missing.
  return so.whole() && fits(snap, old) ? snap : undefined;
}

async function get({ opts, known, emit, signal }: Peer, task: string): Promise<Snap | undefined> {
  const so = track(opts.id, emit);
  const params = { id: task, historyLength: 0 };
  so.add({ task: await call(opts, known.to, { method: 'GetTask', params, signal }) });
  return so.snap();
}

async function subscribe(peer: Peer, task: string): Promise<Live | undefined> {
  const { opts, known, emit, signal } = peer;
  const what = { method: 'SubscribeToTask', params: { id: task }, signal };
  const so = track(opts.id, emit);
  const events = await stream(opts, known.to, what);
  try {
    const first = await events.next();
    if (first.done !== true) {
      so.add(first.value);
    }
    return { events, track: so };
  } catch (error) {
    await close(events);
    if (error instanceof RemoteError) {
      // It is over, or cannot be followed.
      return undefined;
    }
    throw error;
  }
}

function passing(error: unknown): boolean {
  return error instanceof ConnectionError && error.isRetryable;
}

// Waits until a task is over or asks something. An agent that cannot be reached for a moment does
// not lose the task, so this only gives up after some failures in a row.
export async function settle(peer: Peer, { task, live, old }: Wait): Promise<Snap> {
  const { opts, known, signal } = peer;
  const { poll = cfg.poll } = opts;
  const now = { live, streams: known.streams, fails: 0 };
  async function look(): Promise<Snap | undefined> {
    const source = now.live ?? (now.streams ? await subscribe(peer, task) : undefined);
    now.live = undefined;
    now.streams &&= source !== undefined;
    // A connection that broke, or was silent for too long, says nothing about the task.
    const [heard] = await Promise.allSettled([source && listen(source, old)]);
    if (heard.status === 'rejected' && !passing(heard.reason)) {
      throw heard.reason;
    }
    const snap = heard.status === 'fulfilled' ? heard.value : undefined;
    return snap ?? get(peer, task);
  }
  for (;;) {
    try {
      const snap = await look();
      if (fits(snap, old)) {
        return snap;
      }
      now.fails = 0;
    } catch (error) {
      now.fails += 1;
      if (!passing(error) || now.fails >= cfg.tries) {
        throw error;
      }
    }
    const delay = Math.min(poll * cfg.grow ** now.fails, Math.max(poll, cfg.last));
    await setTimeout(delay, undefined, { ...(signal && { signal }) });
  }
}

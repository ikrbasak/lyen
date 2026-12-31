import { FailedError, NotFoundError } from '#src/run/error';
import type { Row } from '#src/run/record';
import { join } from '#src/run/relay';
import type { Follower } from '#src/run/relay';
import type { Event } from '#src/run/scope';
import { createStream, feed } from '#src/run/stream';
import type { Stream } from '#src/run/stream';
import type { Outcome, Tape } from '#src/run/tape';
import type { Tracker } from '#src/run/track';
import type { Events } from '#src/service/events';
import type { Hub } from '#src/worker/hub';
import { halted, look } from '#src/worker/result';
import type { Found, Target } from '#src/worker/result';
import { watch } from '#src/worker/watch';

type Push = (event: Event) => void;

// Follows a run of this process, until it ends or nobody listens any more.
async function play(tape: Tape, push: Push, signal: AbortSignal): Promise<Outcome | false> {
  const { promise, resolve } = Promise.withResolvers<false>();
  function quit(): void {
    resolve(false);
  }
  signal.addEventListener('abort', quit);
  const stop = tape.play(push);
  try {
    return await Promise.race([tape.ended, promise]);
  } finally {
    stop();
    signal.removeEventListener('abort', quit);
  }
}

/**
 * Follows a run where it is active, until it ends there.
 *
 * @param events - What connects the processes.
 * @param tape - The tape of the run, if this process has it.
 * @param follower - Who follows it.
 * @param active - Whether another process may have it.
 * @returns How it ended, or false if it cannot be heard.
 */
export async function attach(
  events: Events | undefined,
  tape: Tape | undefined,
  follower: Follower,
  active: () => Promise<boolean>,
): Promise<Outcome | false> {
  if (tape) {
    follower.begun?.(tape.begun);
    return play(tape, follower.push, follower.signal);
  }
  return events && (await active()) ? join(events, follower) : false;
}

// An error from another process arrives as text, but the record says more.
function reason(error: unknown, run: Row | undefined, id: string): Error {
  if (error instanceof Error) {
    return error;
  }
  return (run && halted(run)) ?? new FailedError(id, String(error));
}

// Follows a run wherever it is active, and between two tries or pauses waits
// until it goes on.
export function follow(
  hub: Hub,
  { tape: find }: Tracker,
  target: Target,
  signal: AbortSignal = new AbortController().signal,
): Stream<unknown> {
  const { id, name } = target;
  const { events, saved, ends } = hub;
  const { events: heard, push, close } = feed();
  const seen = new Set<string>();

  async function hear(): Promise<Outcome | false> {
    return attach(events, find(name, id), { id, name, push, seen, signal }, async () => {
      const run = await saved.peek(id);
      return run ? run.status === 'running' : !(await ends.read(id));
    });
  }

  async function next(): Promise<Found | undefined> {
    const outcome = await hear();
    signal.throwIfAborted();
    if (outcome !== false && outcome.ok) {
      return { data: outcome.data };
    }
    const run = await saved.peek(id);
    const queued = run?.job !== undefined;
    if (outcome !== false && !queued) {
      throw reason(outcome.error, run, id);
    }
    const found = await look(hub, target);
    // Without a worker, nobody goes on with a run that was cut off.
    if (!found && !queued) {
      throw new NotFoundError('run', id);
    }
    return found;
  }

  async function finish(): Promise<unknown> {
    const { data } = await watch(hub, id, { signal, look: next });
    return data;
  }

  return createStream(id, heard, finish(), close);
}

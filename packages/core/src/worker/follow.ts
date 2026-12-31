import { FailedError, NotFoundError } from '#src/run/error';
import type { Saved } from '#src/run/record';
import { join } from '#src/run/relay';
import type { Event } from '#src/run/scope';
import { createStream, feed } from '#src/run/stream';
import type { Stream } from '#src/run/stream';
import type { Outcome, Tape } from '#src/run/tape';
import type { Tracker } from '#src/run/track';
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

// An error from another process arrives as text, but the record says more.
function reason(error: unknown, run: Saved | undefined, id: string): Error {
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
  const { events: remote, saved, ends } = hub;
  const { events: heard, push, close } = feed();
  const seen = new Set<string>();

  async function hear(): Promise<Outcome | false> {
    const tape = find(name, id);
    if (tape) {
      return play(tape, push, signal);
    }
    const run = await saved.read(id);
    const active = run ? run.status === 'running' : !(await ends.read(id));
    return active && remote ? join(remote, { id, name, push, seen, signal }) : false;
  }

  async function next(): Promise<Found | undefined> {
    const outcome = await hear();
    signal.throwIfAborted();
    if (outcome !== false && outcome.ok) {
      return { data: outcome.data };
    }
    const run = await saved.read(id);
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

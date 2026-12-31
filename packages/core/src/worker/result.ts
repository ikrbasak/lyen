import { FailedError, NotFoundError, StoppedError, SuspendedError } from '#src/run/error';
import type { Saved } from '#src/run/record';
import { automatic } from '#src/run/topic';
import { createBell } from '#src/worker/bell';
import type { Hub } from '#src/worker/hub';

const cfg = { topic: 'end/', poll: 1000 } as const;

// Tells everyone who waits for a run to look at it again.
export async function announce({ waiting, events, log }: Hub, id: string): Promise<void> {
  for (const wake of waiting.get(id) ?? []) {
    wake();
  }
  try {
    await events?.publish(cfg.topic + id, {});
  } catch (error) {
    // Those who wait also look by themselves.
    log.warn({ run: id, err: error }, 'Events failed');
  }
}

// Why a run will not get any further by itself, if that is so.
function halted({ id, status, question, state, until, error = '' }: Saved): Error | undefined {
  if (status === 'paused' && !automatic(question)) {
    return new SuspendedError({ id, question, state, until });
  }
  if (until !== undefined) {
    return undefined;
  }
  if (status === 'failed') {
    return new FailedError(id, error);
  }
  return status === 'stopped' ? new StoppedError(id) : undefined;
}

type Found = { readonly data: unknown };

async function look({ saved, ends }: Hub, name: string, id: string): Promise<Found | undefined> {
  // A result is kept before the run is removed, so this order misses nothing.
  const run = await saved.read(id);
  if (run) {
    const error = run.name === name ? halted(run) : new NotFoundError('run', id);
    if (error) {
      throw error;
    }
    return undefined;
  }
  const end = await ends.read(id);
  if (end?.name !== name) {
    throw new NotFoundError('run', id);
  }
  return { data: end.data };
}

type Close = () => Promise<void>;

async function hear({ events, log }: Hub, id: string, wake: () => void): Promise<Close> {
  try {
    const close = await events?.subscribe(cfg.topic + id, wake);
    return async () => close?.();
  } catch (error) {
    log.warn({ run: id, err: error }, 'Events failed');
    return async () => {
      // There is nothing to close.
    };
  }
}

// Waits until a queued run has ended.
export async function result(
  hub: Hub,
  { name, id }: { readonly name: string; readonly id: string },
  signal: AbortSignal | undefined,
): Promise<unknown> {
  const { waiting } = hub;
  const { ring, wait } = createBell();
  const all = waiting.get(id) ?? new Set();
  waiting.set(id, all.add(ring));
  signal?.addEventListener('abort', ring);
  const close = await hear(hub, id, ring);
  try {
    for (;;) {
      signal?.throwIfAborted();
      const found = await look(hub, name, id);
      if (found) {
        return found.data;
      }
      await wait(cfg.poll);
    }
  } finally {
    signal?.removeEventListener('abort', ring);
    all.delete(ring);
    if (all.size === 0 && waiting.get(id) === all) {
      waiting.delete(id);
    }
    await Promise.allSettled([close()]);
  }
}

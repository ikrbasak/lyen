import { FailedError, NotFoundError, StoppedError, SuspendedError } from '#src/run/error';
import type { Saved } from '#src/run/record';
import { automatic } from '#src/run/topic';
import type { Hub } from '#src/worker/hub';
import { watch } from '#src/worker/watch';

// Why a run will not get any further by itself, if that is so.
export function halted({
  id,
  status,
  question,
  state,
  until,
  error = '',
}: Saved): Error | undefined {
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

export type Target = { readonly name: string; readonly id: string };

export type Found = { readonly data: unknown };

// What a queued run returned, or undefined while it has not ended.
export async function look({ saved, ends }: Hub, { name, id }: Target): Promise<Found | undefined> {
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

// Waits until a queued run has ended.
export async function result(
  hub: Hub,
  target: Target,
  signal: AbortSignal | undefined,
): Promise<unknown> {
  const { data } = await watch(hub, target.id, { signal, look: async () => look(hub, target) });
  return data;
}

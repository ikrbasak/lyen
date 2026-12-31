import { FailedError, NotFoundError, StoppedError, SuspendedError } from '#src/run/error';
import type { Row } from '#src/run/record';
import { automatic } from '#src/run/topic';
import type { Hub } from '#src/worker/hub';
import type { Peeked } from '#src/worker/peek';
import { watch } from '#src/worker/watch';

// Why a run will not get any further by itself, if that is so.
export function halted({ id, status, question, until, error = '' }: Row): Error | undefined {
  if (status === 'paused' && !automatic(question)) {
    return new SuspendedError({ id, question, state: undefined, until });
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
  const run = await saved.peek(id);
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

// Says how a run is doing, without waiting for it.
export async function peek({ saved, ends }: Hub, target: Target): Promise<Peeked<unknown>> {
  const { name, id } = target;
  // A result is kept before the run is removed, so this order misses nothing.
  const run = await saved.peek(id);
  if (!run) {
    const end = await ends.read(id);
    if (end?.name !== name) {
      throw new NotFoundError('run', id);
    }
    return { id, time: end.time ?? 0, status: 'done', data: end.data };
  }
  if (run.name !== name) {
    throw new NotFoundError('run', id);
  }
  const { status, time, until } = run;
  const end = halted(run);
  if (end instanceof SuspendedError) {
    return { id, time, status: 'paused', question: end.question };
  }
  if (end instanceof FailedError) {
    return { id, time, status: 'failed', error: end.reason };
  }
  if (end instanceof StoppedError) {
    return { id, time, status: 'stopped' };
  }
  return status === 'running'
    ? { id, time, status }
    : { id, time, status: 'queued', ...(until !== undefined && { until }) };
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

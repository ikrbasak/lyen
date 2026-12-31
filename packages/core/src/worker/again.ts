import type { NewRunOptions } from '#src/app';
import { root } from '#src/run/scope';
import type { Scope } from '#src/run/scope';
import type { Tracker } from '#src/run/track';
import type { Bag } from '#src/tool/exec';
import type { Hub } from '#src/worker/hub';
import { announce } from '#src/worker/result';

type Again = { readonly name: string; readonly id: string; readonly answer?: Scope['answer'] };

export type LooseOptions = { readonly context?: Bag } & NewRunOptions;

// Goes on with a saved run in this process. No worker can take it meanwhile.
export async function again(
  hub: Hub,
  { load, go }: Tracker,
  { name, id, answer, base }: Again & { readonly base: Pick<Scope, 'cache' | 'trace'> },
  { context, signal, ...rest }: LooseOptions = {},
): Promise<unknown> {
  const { store, log, jobs } = hub;
  async function next(lost?: AbortSignal): Promise<unknown> {
    const old = await load(name, id);
    const { input, state, job } = old;
    const ends = AbortSignal.any([signal, lost].filter((item) => item !== undefined));
    const scope = root({ ...base, ...rest, store, log, id, state, answer, signal: ends });
    return go({ name, input, context: context ?? job?.context, old, lost }, scope);
  }
  const { job } = await load(name, id);
  if (!job) {
    return next();
  }
  try {
    return await jobs.hold(id, async ({ lost }) => next(lost));
  } finally {
    await announce(hub, id);
  }
}

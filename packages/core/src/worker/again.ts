import type { NewRunOptions } from '#src/options';
import { root } from '#src/run/scope';
import type { Scope } from '#src/run/scope';
import type { Tracker } from '#src/run/track';
import { open } from '#src/talk/mail';
import { reenter } from '#src/talk/next';
import type { Bag } from '#src/tool/exec';
import { guard, haltkey } from '#src/worker/halt';
import type { Hub } from '#src/worker/hub';
import type { Lease } from '#src/worker/lease';
import { rewind } from '#src/workflow/rewind';
import { announce } from '#src/worker/watch';

// As long as `hold` takes its lease for.
const cfg = { lease: 30_000 } as const;

type Again = {
  readonly name: string;
  readonly id: string;
  readonly answer?: Scope['answer'];
  /** The step to go back to. */
  readonly from?: string;
};

export type LooseOptions = { readonly context?: Bag } & NewRunOptions;

// Goes on with a saved run in this process. No worker can take it meanwhile.
export async function again(
  hub: Hub,
  { load, go }: Tracker,
  { name, id, answer, from, base }: Again & { readonly base: Pick<Scope, 'cache' | 'trace'> },
  { context, signal, tags, ...rest }: LooseOptions = {},
): Promise<unknown> {
  const { store, log, jobs, saved } = hub;
  async function next(lease?: Lease): Promise<unknown> {
    const lost = lease?.lost;
    const old = await load(name, id);
    await reenter(hub, old);
    const post = lease && open(hub, old.job, lease);
    const { input, job } = old;
    const moved = from !== undefined;
    const state = moved
      ? rewind(hub.tool(name), from, await saved.progress.history(id, old.from))
      : old.state;
    const ends = [signal, lost].filter((item) => item !== undefined);
    const stop = lease && guard(store, old, { ttl: cfg.lease, ends });
    const scope = root({
      ...base,
      ...rest,
      store,
      log,
      id,
      state,
      tags: tags ?? job?.tags,
      answer,
      signal: stop?.signal ?? AbortSignal.any(ends),
      mail: post?.mail,
    });
    try {
      return await go({ name, input, context: context ?? job?.context, old, lost, moved }, scope);
    } finally {
      stop?.close();
      post?.close();
    }
  }
  const { job } = await load(name, id);
  if (!job) {
    return next();
  }
  try {
    return await jobs.hold(id, async (lease) => {
      // Going on is the newer wish.
      await store.delete(haltkey(id));
      return next(lease);
    });
  } finally {
    await announce(hub, id);
  }
}

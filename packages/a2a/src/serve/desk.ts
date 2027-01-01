import { setTimeout } from 'node:timers/promises';
import { BusyError, takeLease } from '@lyen/core';
import type { Store } from '@lyen/core';
import type { Data } from '#src/data';
import type { Runner, Settings } from '#src/serve/options';

const cfg = {
  max: 4_000_000,
  keep: 604_800_000,
  files: ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf'],
  lease: 10_000,
  pause: 20,
  tries: 100,
} as const;

/** All that the parts of one server share. */
export type Desk = {
  readonly app: Runner;
  /** The key of the agent. */
  readonly agent: string;
  readonly opts: Settings & Required<Pick<Settings, 'max' | 'keep' | 'files'>>;
};

/** One request, and for whom it is. */
export type Call = {
  readonly caller: string;
  readonly context: Data | undefined;
  readonly signal: AbortSignal;
};

export function deskof(app: Runner, agent: string, opts: Settings): Desk {
  const { max = cfg.max, keep = cfg.keep, files = cfg.files } = opts;
  return { app, agent, opts: { ...opts, max, keep, files, log: opts.log.child({ a2a: opts.id }) } };
}

// Does something with a task that no other request does at the same time, in any process.
export async function alone<TData>(
  store: Store,
  id: string,
  work: () => Promise<TData>,
): Promise<TData> {
  for (;;) {
    const { lease, until } = await takeLease(store, `a2a/${id}`, cfg.lease);
    if (lease) {
      try {
        return await work();
      } finally {
        await lease.release();
      }
    }
    const rest = Math.max(until - Date.now(), 1);
    await setTimeout(Math.min(cfg.pause, rest));
  }
}

// Does something with a run that a worker may just be letting go of.
export async function patient<TData>(work: () => Promise<TData>): Promise<TData> {
  for (let tries = 0; ; tries += 1) {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof BusyError) || tries >= cfg.tries) {
        throw error;
      }
      await setTimeout(cfg.pause);
    }
  }
}

import { BusyError } from '#src/run/error';
import type { Records, Saved } from '#src/run/record';
import type { Store } from '#src/service/store';
import { take } from '#src/worker/lease';
import type { Lease } from '#src/worker/lease';

const cfg = { prefix: 'due/', digits: 15, lease: 30_000, longest: 3_600_000, factor: 2 } as const;

/** A run that is due at some time. */
export type Due = {
  readonly key: string;
  readonly id: string;
  readonly name: string;
  readonly time: number;
};

/** What to do with a run after it ended, besides what its record says. */
export type After = {
  /** Whether a failed run may run again. */
  readonly retry: boolean;
  /** Whether a stopped run goes back to the queue. */
  readonly again?: boolean;
};

/** The queued runs of one app. */
export type Jobs = {
  /** Queues a run, unless there is one with its id. */
  add(run: Saved, until: number): Promise<void>;
  /** Reads what is due next, in order. */
  due(opts: { after: string | undefined; first: number }): Promise<readonly Due[]>;
  /** Makes the queue agree with the record of a run that is not active. */
  settle(id: string, key: string | undefined, after: After): Promise<void>;
  /** Does something with a queued run while no worker can. */
  hold<TData>(id: string, work: (lease: Lease) => Promise<TData>): Promise<TData>;
  /** Brings back entries that a crash kept from being written. */
  repair(): Promise<void>;
};

export function duekey(id: string, until: number): string {
  return `${cfg.prefix}${String(Math.ceil(until)).padStart(cfg.digits, '0')}/${id}`;
}

function isentry(value: unknown): value is { readonly id: string; readonly name: string } {
  return typeof value === 'object' && value !== null && 'id' in value && 'name' in value;
}

function backoff({ job }: Saved): number {
  const { tries = 1, retry } = job ?? {};
  return Math.min((retry?.delay ?? 0) * cfg.factor ** (tries - 1), cfg.longest);
}

export function wakekey(id: string): string {
  return `wake/${encodeURIComponent(id)}`;
}

// An event may have come before the run was seen to pause.
async function woken(store: Store, { id }: Saved): Promise<boolean> {
  const key = wakekey(id);
  const found = (await store.get(key)) !== undefined;
  if (found) {
    await store.delete(key);
  }
  return found;
}

type Place = { readonly store: Store; readonly saved: Records };

// Returns when the run goes on, if it does by itself.
async function plan(
  { store, saved }: Place,
  run: Saved,
  { retry, again = false }: After,
): Promise<number | undefined> {
  const { status, job, until } = run;
  if (status === 'paused' && job && (await woken(store, run))) {
    const now = Date.now();
    await saved.write({ ...run, until: now });
    return now;
  }
  if (status === 'queued' || status === 'running' || status === 'paused') {
    return until;
  }
  const more = status === 'failed' && retry && job !== undefined && job.tries <= job.retry.max;
  if (job && (more || (status === 'stopped' && again))) {
    const next = Date.now() + (more ? backoff(run) : 0);
    // Being stopped by the worker is not the fault of the run.
    const tries = more ? job.tries : job.tries - 1;
    await saved.write({ ...run, status: 'queued', until: next, job: { ...job, tries } });
    return next;
  }
  if (until !== undefined) {
    await saved.write({ ...run, until: undefined });
  }
  return undefined;
}

// Keeps the runs that wait for a worker. The record of a run says when it is
// due, and a sorted entry points to it, so a worker finds it without reading
// all records. The record is always written first.
export function jobs(store: Store, saved: Records): Jobs {
  async function point({ id, name }: Saved, until: number): Promise<string> {
    const key = duekey(id, until);
    await store.set(key, { id, name });
    return key;
  }

  const res: Jobs = {
    add: async (run, until) => {
      const fresh = await saved.add({ ...run, until });
      const old = fresh ? undefined : await saved.read(run.id);
      if (fresh || old?.status === 'queued') {
        await point(run, old?.until ?? until);
      }
    },
    due: async ({ after = cfg.prefix, first }) => {
      const list = await store.list(cfg.prefix, { after, first });
      return list.flatMap(({ key, value }) => {
        const time = Number(key.slice(cfg.prefix.length, cfg.prefix.length + cfg.digits));
        return isentry(value) ? { key, id: value.id, name: value.name, time } : [];
      });
    },
    settle: async (id, key, after) => {
      const run = await saved.read(id);
      if (!run) {
        await store.delete(wakekey(id));
      }
      const until = run && (await plan({ store, saved }, run, after));
      const next = run && until !== undefined ? await point(run, until) : undefined;
      if (key !== undefined && key !== next) {
        await store.delete(key);
      }
    },
    hold: async (id, work) => {
      const { lease } = await take(store, id, cfg.lease);
      if (!lease) {
        throw new BusyError(id);
      }
      try {
        const old = await saved.read(id);
        const key = old?.until === undefined ? undefined : duekey(id, old.until);
        try {
          return await work(lease);
        } finally {
          if (!lease.lost.aborted) {
            await res.settle(id, key, { retry: false });
          }
        }
      } finally {
        await lease.release();
      }
    },
    repair: async () => {
      for (const run of await saved.all()) {
        if (run.job && run.until !== undefined) {
          await point(run, run.until);
        }
      }
    },
  };
  return res;
}

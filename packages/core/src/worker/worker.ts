import { MovedError } from '#src/run/moved';
import type { Events } from '#src/service/events';
import type { Logger } from '#src/service/log';
import { createBell } from '#src/worker/bell';
import { dispatch } from '#src/worker/dispatch';
import { topic } from '#src/worker/hub';
import type { Hub, LooseWork } from '#src/worker/hub';
import type { Due } from '#src/worker/jobs';
import { runner } from '#src/worker/runner';
import type { Ran } from '#src/worker/runner';
import { createGate } from '#src/worker/limit';
import { timer } from '#src/worker/timer';

const cfg = { limit: 10, poll: 1000, page: 100, rest: 5, clean: 60_000, lease: 30_000 } as const;

/** Takes queued runs until it is stopped. Returned by `app.work`. */
export type Worker = {
  /**
   * Takes no more runs, and resolves once the active ones have ended. After
   * `wait` milliseconds it stops them, and they go on in another worker from
   * their last saved progress.
   *
   * @example
   * ```ts
   * process.once("SIGTERM", () => worker.stop({ wait: 10_000 }));
   * ```
   */
  stop: (opts?: { readonly wait?: number }) => Promise<void>;
};

// The runs that are active in this worker.
type Pool = {
  readonly size: () => number;
  readonly fits: (due: Due) => boolean;
  readonly begin: (due: Due) => void;
  /** When the first entry that has to wait may run. */
  readonly next: () => number;
  readonly idle: () => Promise<void>;
};

// An entry that could not run, and what it waits for.
type Rest = { readonly until: number; readonly group: string | undefined };

function createPool(
  { has, log }: Hub,
  opts: LooseWork & { readonly poll: number; readonly limit: number },
  run: (due: Due) => Promise<Ran>,
  ended: () => void,
): Pool {
  const { limit, limits = {}, poll } = opts;
  const live = new Map<string, { readonly name: string; readonly run: Promise<void> }>();
  // When to look again at entries that could not run.
  const later = new Map<string, Rest>();

  function rest(key: string, { until, group }: Ran): void {
    if (until !== undefined) {
      later.set(key, { until, group });
    }
    // The others that wait for the same limit need not find out by themselves.
    for (const [other, old] of group === undefined ? [] : later) {
      if (old.group === group) {
        later.set(other, { until: until ?? Date.now(), group });
      }
    }
  }

  async function one(due: Due): Promise<void> {
    const { id, key } = due;
    try {
      const { until, group } = await run(due);
      const longest = Date.now() + poll * cfg.rest;
      rest(key, { group, until: until === undefined ? undefined : Math.min(until, longest) });
    } catch (error) {
      rest(key, { until: Date.now() + poll });
      log.error({ run: id, err: error }, 'The worker failed');
    } finally {
      live.delete(id);
      ended();
    }
  }

  const pool: Pool = {
    size: () => live.size,
    fits: ({ key, id, name }) => {
      const count = [...live.values()].filter((item) => item.name === name).length;
      const rested = (later.get(key)?.until ?? 0) <= Date.now();
      const own = limits[name];
      const { worker = limit } = typeof own === 'object' ? own : { worker: own };
      return rested && has(name) && !live.has(id) && count < worker;
    },
    begin: (due) => {
      later.delete(due.key);
      // Those that another worker has run by now.
      for (const [key, { until }] of later) {
        if (until + cfg.clean <= Date.now()) {
          later.delete(key);
        }
      }
      live.set(due.id, { name: due.name, run: one(due) });
    },
    next: () => {
      const times = [...later.values()].map(({ until }) => until);
      return Math.min(...times.filter((until) => until > Date.now()));
    },
    idle: async () => {
      await Promise.all([...live.values()].map(async (item) => item.run));
    },
  };
  return pool;
}

// Hears of runs that are queued in other processes.
async function hear(
  events: Events | undefined,
  log: Logger,
  wake: () => void,
): Promise<() => Promise<void>> {
  try {
    const close = await events?.subscribe(topic, wake);
    return async () => close?.();
  } catch (error) {
    log.warn({ err: error }, 'Events failed');
    return async () => {
      // There is nothing to close.
    };
  }
}

// Starts a worker.
export function work(hub: Hub, opts: LooseWork): Worker {
  const { jobs, bells, events, log } = hub;
  const { limit = cfg.limit, poll = cfg.poll, crons = [] } = opts;
  const closing = new AbortController();
  const { ring: wake, wait } = createBell();
  const now = { open: true, clean: 0 };
  const { tick } = timer(hub, crons, poll);
  const ttl = opts.lease ?? cfg.lease;
  const gate = createGate(hub.store, opts.limits ?? {}, ttl);
  const run = runner(hub, { ...opts, ttl, gate }, closing.signal);
  const pool = createPool(hub, { ...opts, poll, limit }, run, wake);

  // Starts all that is due and fits, and returns when to look again.
  async function look(after?: string): Promise<number> {
    const next = Date.now() + poll;
    const page = await jobs.due({ after, first: cfg.page });
    for (const due of page) {
      if (due.time > Date.now()) {
        return Math.min(due.time, next);
      }
      if (now.open && pool.size() < limit && pool.fits(due)) {
        pool.begin(due);
      }
    }
    const more = page.length === cfg.page && now.open && pool.size() < limit;
    return more ? look(page.at(-1)?.key) : next;
  }

  async function clean(): Promise<void> {
    if (now.clean <= Date.now()) {
      now.clean = Date.now() + cfg.clean;
      await hub.ends.clean();
      await gate.clean();
    }
  }

  async function loop(): Promise<void> {
    try {
      await jobs.repair();
    } catch (error) {
      log.error({ err: error }, 'The worker could not check the queue');
    }
    while (now.open) {
      let next = Date.now() + poll;
      try {
        await clean();
        await dispatch(hub);
        next = Math.min(await tick(), await look(), pool.next());
      } catch (error) {
        log.error({ err: error }, 'The worker could not read the queue');
      }
      if (now.open) {
        await wait(next - Date.now());
      }
    }
  }

  function abort(): void {
    closing.abort(new MovedError('The worker was stopped'));
  }

  bells.add(wake);
  const heard = hear(events, log, wake);
  const looped = loop();
  const worker: Worker = {
    stop: async ({ wait: longest } = {}) => {
      now.open = false;
      bells.delete(wake);
      wake();
      const time = longest === undefined ? undefined : setTimeout(abort, longest);
      await looped;
      await pool.idle();
      clearTimeout(time);
      const close = await heard;
      await Promise.allSettled([close()]);
    },
  };
  return worker;
}

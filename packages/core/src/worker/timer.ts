import { hopeless } from '#src/tool/exec';
import { clock } from '#src/worker/cron';
import type { Clock } from '#src/worker/cron';
import type { Hub, LooseCron } from '#src/worker/hub';
import { markof, plans, readplan } from '#src/worker/plan';
import type { Plan } from '#src/worker/plan';

// How late a schedule may still fire, for example because a worker just started.
const late = 60_000;

/** Fires what is due, and returns when to do so again. */
export type Timer = { readonly tick: () => Promise<number> };

type Entry = {
  readonly cron: LooseCron;
  readonly after: Clock;
  readonly now: { at: number };
  /** The version of a schedule that can change. */
  readonly time?: number;
};

function enter(cron: LooseCron, from: number): Entry {
  const after = clock(cron.cron, cron.zone ?? 'UTC');
  return { cron, after, now: { at: after(from) } };
}

// Queues a run for each schedule when its time comes. All workers try, and the
// id of the run and a mark of the last time let only one succeed.
export function timer(hub: Hub, crons: readonly LooseCron[], poll: number): Timer {
  const { store, log } = hub;
  const fixed = crons.map((cron) => enter(cron, Date.now()));
  const ids = new Set(crons.map(({ id }) => id));
  if (ids.size < crons.length) {
    throw new Error('Two crons have the same id');
  }
  let moving: ReadonlyMap<string, Entry> = new Map();
  let next = 0;

  function renew({ cron, time }: Plan): readonly [string, Entry][] {
    const old = moving.get(cron.id);
    if (old?.time === time) {
      return [[cron.id, old]];
    }
    try {
      return [[cron.id, { ...enter(cron, Math.max(time, Date.now() - late)), time }]];
    } catch (error) {
      log.error({ cron: cron.id, err: error }, 'A schedule is invalid');
      return [];
    }
  }

  // Looks for schedules that were added or changed.
  async function read(): Promise<void> {
    if (next <= Date.now()) {
      const list = await plans(hub);
      const own = list.filter(
        ({ cron, paused }) => !paused && hub.has(cron.run) && !ids.has(cron.id),
      );
      moving = new Map(own.flatMap((plan) => renew(plan)));
      next = Date.now() + poll;
    }
  }

  async function fire({ cron, now: { at }, time }: Entry): Promise<void> {
    const { id, name, run, input, context } = cron;
    if (time !== undefined) {
      const plan = await readplan(hub, id);
      if (plan?.time !== time) {
        // It was changed or removed a moment ago.
        return;
      }
    }
    const last = await store.get(markof(id));
    if (typeof last !== 'number' || last < at) {
      log.debug({ cron: id }, `Cron "${name}" is due`);
      await hub.queue(run, input, { id: `${id}/${new Date(at).toISOString()}`, context, keep: 0 });
      await store.set(markof(id), at);
    }
  }

  async function attempt(entry: Entry): Promise<void> {
    try {
      await fire(entry);
    } catch (error) {
      if (!hopeless(error)) {
        throw error;
      }
      // The same input would only fail again, and must not hold up the others.
      log.error({ cron: entry.cron.id, err: error }, 'A schedule could not run');
    }
  }

  const res: Timer = {
    tick: async () => {
      await read();
      const all = [...fixed, ...moving.values()];
      for (const entry of all) {
        if (entry.now.at <= Date.now()) {
          await attempt(entry);
          entry.now.at = entry.after(Date.now());
        }
      }
      return Math.min(...all.map(({ now }) => now.at));
    },
  };
  return res;
}

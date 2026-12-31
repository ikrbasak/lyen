import { clock } from '#src/worker/cron';
import type { Hub, LooseCron } from '#src/worker/hub';

/** Fires what is due, and returns when to do so again. */
export type Timer = { readonly tick: () => Promise<number> };

// Queues a run for each schedule when its time comes. All workers try, and the
// id of the run and a mark of the last time let only one succeed.
export function timer(hub: Hub, crons: readonly LooseCron[]): Timer {
  const all = crons.map((cron) => {
    const after = clock(cron.cron, cron.zone ?? 'UTC');
    return { cron, after, now: { at: after(Date.now()) } };
  });
  if (new Set(crons.map(({ id }) => id)).size < crons.length) {
    throw new Error('Two crons have the same id');
  }
  async function fire({ id, name, run, input, context }: LooseCron, at: number): Promise<void> {
    const mark = `cron/${id}`;
    const last = await hub.store.get(mark);
    if (typeof last !== 'number' || last < at) {
      hub.log.debug({ cron: id }, `Cron "${name}" is due`);
      await hub.queue(run, input, { id: `${id}/${new Date(at).toISOString()}`, context, keep: 0 });
      await hub.store.set(mark, at);
    }
  }
  const res: Timer = {
    tick: async () => {
      for (const { cron, after, now } of all) {
        if (now.at <= Date.now()) {
          await fire(cron, now.at);
          now.at = after(Date.now());
        }
      }
      return Math.min(...all.map(({ now }) => now.at));
    },
  };
  return res;
}

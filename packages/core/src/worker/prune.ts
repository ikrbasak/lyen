import { removed as results } from '#src/run/end';
import { records } from '#src/run/record';
import type { Row, Status } from '#src/run/record';
import { isticket, mailof } from '#src/run/topic';
import type { Cache } from '#src/service/cache';
import { before, pages } from '#src/service/pages';
import type { Aged } from '#src/service/pages';
import type { Store } from '#src/service/store';
import { isseen, isseenkey } from '#src/talk/box';
import { sentat } from '#src/worker/dispatch';
import { haltkey } from '#src/worker/halt';
import { duekey, wakekey } from '#src/worker/jobs';
import { take } from '#src/worker/lease';

const cfg = { batch: 100, lease: 30_000, status: ['failed', 'stopped'] } as const;

/** What {@link prune} takes. It removes nothing that is not named here. */
export type PruneOptions = {
  /** The store of the app. */
  readonly store: Store;
  /**
   * Runs whose status has not changed for `age` milliseconds. Only those that failed or were stopped,
   * unless `status` names others. Finished runs are not kept, so there are none to remove.
   *
   * A paused run may still get its answer. A run that is `running` may have been cut off, or may
   * still be active: one that a worker has is left alone, but one that was started with `app.run`
   * looks the same in both cases, so choose an age that no run reaches.
   */
  readonly runs?: { readonly age: number; readonly status?: readonly Status[] };
  /** Results of queued runs that ended so long ago, even if `keep` was longer, and all whose `keep` is over. */
  readonly results?: { readonly age: number };
  /**
   * Events that no worker could handle for so long, and what is left of waits whose run is gone.
   * Also the ids given to `app.say` for messages that were read so long ago, so choose an age after
   * which nobody sends the same message again.
   */
  readonly events?: { readonly age: number };
  /** Removes what is no longer valid. Each entry has its own time to live, so there is no age. */
  readonly cache?: Cache;
} & Omit<Aged, 'age'>;

/** How much {@link prune} removed. */
export type Pruned = {
  readonly runs: number;
  readonly results: number;
  readonly events: number;
  readonly cache: number;
};

type Place = { readonly store: Store } & Omit<Aged, 'age'>;

// Does something that no other process can do at the same time. Returns whether it did.
async function alone(store: Store, id: string, work: () => Promise<boolean>): Promise<boolean> {
  const { lease } = await take(store, id, cfg.lease);
  if (!lease) {
    return false;
  }
  try {
    return await work();
  } finally {
    await lease.release();
  }
}

async function runs(
  place: Place,
  { age, status = cfg.status }: NonNullable<PruneOptions['runs']>,
): Promise<number> {
  const { store } = place;
  const saved = records(store);
  const time = before(age);
  const wanted = new Set<Status>(status);
  const isold = (run: Row): boolean => wanted.has(run.status) && run.time <= time;
  let count = 0;
  for await (const { value } of pages(store, 'run/', place)) {
    const run = saved.row(value);
    if (run && isold(run)) {
      const { id } = run;
      const gone = await alone(store, id, async () => {
        const now = await saved.peek(id);
        // Someone may have gone on with it in the meantime.
        if (!now || !isold(now)) {
          return false;
        }
        await store.delete(wakekey(id));
        await store.delete(haltkey(id));
        await store.clear(mailof(id));
        await (now.until === undefined ? undefined : store.delete(duekey(id, now.until)));
        // The record goes last, so that a crash leaves a run that is found again.
        await saved.progress.clear(id);
        await store.delete(`run/${id}`);
        return true;
      });
      count += Number(gone);
    }
  }
  return count;
}

async function events(place: Place, age: number): Promise<number> {
  const { store } = place;
  const saved = records(store);
  const time = before(age);
  let count = 0;
  for await (const { key } of pages(store, 'sent/', place)) {
    if (sentat(key) > time) {
      break;
    }
    const gone = await alone(store, key, async () => {
      const there = (await store.get(key)) !== undefined;
      await store.delete(key);
      return there;
    });
    count += Number(gone);
  }
  for await (const { key, value } of pages(store, 'wait/', place)) {
    const old = isticket(value) && (value.time ?? 0) <= time;
    if (old && !(await saved.peek(value.run))) {
      await store.delete(key);
    }
  }
  for await (const { key } of pages(store, 'got/', place)) {
    if (!(await saved.peek(decodeURIComponent(key.split('/')[1] ?? '')))) {
      await store.delete(key);
    }
  }
  return count;
}

async function handled(place: Place, age: number): Promise<void> {
  const { store } = place;
  const time = before(age);
  for await (const { key, value } of pages(store, 'talk/', place)) {
    if (isseenkey(key) && isseen(value) && value.done && value.time <= time) {
      await store.delete(key);
    }
  }
}

async function stale(cache: Cache, { batch = cfg.batch, signal }: Place): Promise<number> {
  const first = Math.max(1, batch);
  let count = 0;
  for (let last = first; last >= first;) {
    signal?.throwIfAborted();
    last = (await cache.clean?.(first)) ?? 0;
    count += last;
  }
  return count;
}

/**
 * Removes old data for good. Nothing is removed by itself, and nothing that you
 * do not name. It works in small steps, so others can use the store meanwhile,
 * and several processes can do it at once. If it is cut off, run it again.
 *
 * Conversations, knowledge and feedback have a `prune` of their own, on what
 * `createMemory`, `createKnowledge` and `createFeedback` return.
 *
 * @param opts - What to remove, and from where.
 * @returns How much was removed.
 *
 * @example
 * ```ts
 * const day = 86_400_000;
 * const clean = tool({
 *   id: "clean",
 *   name: "Clean up",
 *   description: "Removes old data",
 *   input: z.object({}),
 *   needs: ["store", "memory"],
 *   run: async ({ deps: { store, memory }, signal }) => {
 *     await memory.prune({ age: 365 * day, signal });
 *     return prune({ store, runs: { age: 30 * day }, results: { age: day }, signal });
 *   },
 * });
 * ```
 */
export async function prune(opts: PruneOptions): Promise<Pruned> {
  const { runs: failed, results: ended, events: sent, cache } = opts;
  // All ages are checked before anything is removed.
  for (const part of [failed, ended, sent]) {
    before(part?.age ?? 0);
  }
  await (sent && handled(opts, sent.age));
  const res: Pruned = {
    runs: failed ? await runs(opts, failed) : 0,
    results: ended ? await results(opts, before(ended.age)) : 0,
    events: sent ? await events(opts, sent.age) : 0,
    cache: cache ? await stale(cache, opts) : 0,
  };
  return res;
}

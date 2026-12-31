import { takeLease } from '@lyen/core';
import type { Bell } from '#src/bell';
import type { Box, Item } from '#src/bridge/box';
import type { Desk } from '#src/bridge/desk';
import { createLane } from '#src/bridge/lane';
import type { Lane } from '#src/bridge/lane';
import type { ChatWork, ChatWorker } from '#src/bridge/options';
import type { Received } from '#src/platform';

const cfg = {
  limit: 50,
  poll: 1000,
  lease: 30_000,
  again: { first: 1000, last: 60_000, grow: 2 },
} as const;

/** What a worker shares with its chat. */
export type Shop = {
  readonly desk: Desk;
  readonly box: Box;
  /** Rings when this process has saved something. */
  readonly bell: Bell;
  /** Saves what arrived. */
  readonly arrive: (list: Received['list']) => Promise<void>;
};

/** Why a conversation is left alone for a while. It is known to this process only. */
type Rest = {
  readonly until: number;
  /** What was there. Anything new ends the rest, unless it failed. */
  readonly known: ReadonlySet<string>;
  readonly fails: number;
};

type Floor = Shop & {
  readonly signal: AbortSignal;
  readonly lease: number;
  readonly lanes: Map<string, Lane | undefined>;
  readonly rests: Map<string, Rest>;
};

function grouped(items: readonly Item[]): ReadonlyMap<string, readonly string[]> {
  const res = new Map<string, string[]>();
  for (const { thread, key } of items) {
    const keys = res.get(thread) ?? [];
    keys.push(key);
    res.set(thread, keys);
  }
  return res;
}

function due(rest: Rest | undefined, keys: readonly string[]): boolean {
  const fresh = rest?.fails === 0 && keys.some((key) => !rest.known.has(key));
  return !rest || fresh || rest.until <= Date.now();
}

// Looks after one conversation, if no other process does.
async function look(floor: Floor, thread: string): Promise<void> {
  const { desk, box, lease: ttl, lanes, rests, signal } = floor;
  const { fails = 0 } = rests.get(thread) ?? {};
  const { lease } = await takeLease(desk.store, `chat/${thread}`, ttl);
  if (!lease) {
    return;
  }
  const ends = AbortSignal.any([signal, lease.lost]);
  const lane = createLane({ desk, box, thread, signal: ends, tries: fails });
  lanes.set(thread, lane);
  try {
    const until = await lane.done;
    rests.delete(thread);
    if (until !== undefined) {
      rests.set(thread, { until, known: lane.known, fails: 0 });
    }
  } catch (error) {
    if (!ends.aborted) {
      const { first, last, grow } = cfg.again;
      const until = Date.now() + Math.min(first * grow ** fails, last);
      rests.set(thread, { until, known: lane.known, fails: fails + 1 });
      desk.log.error({ err: error, thread }, 'A conversation is tried again later');
    }
  } finally {
    await lease.release();
    // Something may have arrived just before the end.
    floor.bell.ring();
  }
}

async function guarded(floor: Floor, thread: string): Promise<void> {
  try {
    await look(floor, thread);
  } catch (error) {
    floor.desk.log.warn({ err: error, thread }, 'The store of a chat failed');
  } finally {
    floor.lanes.delete(thread);
  }
}

async function connected({ desk, arrive, signal }: Floor): Promise<void> {
  const { platform, log } = desk;
  try {
    await platform.connect?.({ push: arrive, signal, log });
  } catch (error) {
    if (!signal.aborted) {
      log.error({ err: error }, 'The chat has no connection, and gets no messages');
    }
  }
}

/**
 * Looks after all conversations in which something has arrived.
 *
 * @param shop - The chat.
 * @param opts - How much, and how often to look.
 * @returns How to stop it.
 */
export function startworker(shop: Shop, opts: ChatWork = {}): ChatWorker {
  const { desk, box, bell } = shop;
  const { limit = cfg.limit, poll = cfg.poll, lease = cfg.lease } = opts;
  const stop = new AbortController();
  const { signal } = stop;
  const lanes = new Map<string, Lane | undefined>();
  const rests = new Map<string, Rest>();
  const floor: Floor = { ...shop, signal, lease, lanes, rests };
  const works = new Set<Promise<void>>();

  async function track(work: Promise<void>): Promise<void> {
    works.add(work);
    await work;
    works.delete(work);
  }
  function serve(groups: ReadonlyMap<string, readonly string[]>): void {
    for (const thread of rests.keys()) {
      if (!groups.has(thread) && !lanes.has(thread)) {
        rests.delete(thread);
      }
    }
    for (const [thread, keys] of groups) {
      if (lanes.has(thread)) {
        lanes.get(thread)?.tell(keys);
      } else if (lanes.size < limit && due(rests.get(thread), keys)) {
        lanes.set(thread, undefined);
        void track(guarded(floor, thread));
      }
    }
  }
  async function scan(): Promise<void> {
    while (!signal.aborted) {
      try {
        serve(grouped(await box.list()));
      } catch (error) {
        desk.log.warn({ err: error }, 'The store of a chat failed');
      }
      await bell.wait(poll);
    }
  }
  const line = connected(floor);
  const loop = scan();
  const res: ChatWorker = {
    stop: async () => {
      stop.abort();
      bell.ring();
      await loop;
      await Promise.all([...works, line]);
    },
  };
  return res;
}

import { MovedError } from '#src/run/moved';
import type { Store } from '#src/service/store';

/** The sole right of one process to work on a run. */
export type Lease = {
  /** Aborts when another process may have taken over. */
  readonly lost: AbortSignal;
  readonly release: () => Promise<void>;
  /** Whether no other process had it up to now. */
  readonly held: () => Promise<boolean>;
};

/** A lease, or when to look again if another process has it. */
export type Claim =
  | { readonly lease: Lease; readonly until?: never }
  | { readonly lease?: never; readonly until: number };

type Holder = {
  readonly token: string;
  readonly until: number;
};

const cfg = { root: 'lease/', digits: 9, beats: 3 } as const;

function isholder(value: unknown): value is Holder {
  return typeof value === 'object' && value !== null && 'token' in value && 'until' in value;
}

/**
 * Tries to get the sole right to work on something, among all processes that
 * share a store, and renews it until it is released. Each holder writes a key
 * with the next number, and a store lets only one process add it, so a lease
 * that has run out can have only one new holder. Runs use it with their ids, so
 * begin yours with a word of your own.
 *
 * @param store - Shared by all processes.
 * @param id - What to lease.
 * @param ttl - Milliseconds after which others may take over from a process that is gone.
 * @returns The lease, or when the one of another process runs out.
 *
 * @example
 * ```ts
 * const { lease } = await takeLease(store, "report/daily", 30_000);
 * if (lease) {
 *   try {
 *     await report({ signal: lease.lost });
 *   } finally {
 *     await lease.release();
 *   }
 * }
 * ```
 */
export async function take(store: Store, id: string, ttl: number): Promise<Claim> {
  const prefix = `${cfg.root}${encodeURIComponent(id)}/`;
  const token = crypto.randomUUID();
  const [last] = await store.list(prefix, { last: 1 });
  const other = isholder(last?.value) ? last.value.until : 0;
  if (other > Date.now()) {
    return { until: other };
  }
  const turn = last ? Number(last.key.slice(prefix.length)) + 1 : 0;
  const key = prefix + String(turn).padStart(cfg.digits, '0');
  let until = Date.now() + ttl;
  if (!(await store.add(key, { token, until } satisfies Holder))) {
    return { until };
  }
  const lost = new AbortController();

  async function renew(): Promise<void> {
    const [top] = await store.list(prefix, { last: 1 });
    if (!isholder(top?.value) || top.value.token !== token) {
      until = 0;
      return;
    }
    const next = Date.now() + ttl;
    await store.set(key, { token, until: next } satisfies Holder);
    until = next;
  }
  async function beat(): Promise<void> {
    // A store that fails for a moment is no problem while there is time left.
    await Promise.allSettled([renew()]);
    if (until <= Date.now()) {
      lost.abort(new MovedError(`Another process took over ${id}`));
    }
  }
  const timer = setInterval(() => {
    void beat();
  }, ttl / cfg.beats);
  if (last) {
    await store.delete(last.key);
  }
  const lease: Lease = {
    lost: lost.signal,
    held: async () => {
      const [top] = await store.list(prefix, { last: 1 });
      return isholder(top?.value) && top.value.token === token;
    },
    release: async () => {
      clearInterval(timer);
      if (!lost.signal.aborted) {
        await store.delete(key);
      }
    },
  };
  return { lease };
}

/**
 * Tries to get one of several leases that are all the same.
 *
 * @param store - Shared by all processes.
 * @param group - What the leases are for.
 * @param count - How many there are.
 * @param ttl - As in {@link take}.
 * @returns A lease, or when the next one runs out if all are taken.
 */
export async function takeone(
  store: Store,
  group: string,
  count: number,
  ttl: number,
): Promise<Claim> {
  const list = await store.list(cfg.root + encodeURIComponent(`${group}/`));
  const now = Date.now();
  const taken = new Map<string, number>();
  for (const { key, value } of list) {
    if (isholder(value) && value.until > now) {
      taken.set(decodeURIComponent(key.split('/')[1] ?? ''), value.until);
    }
  }
  for (let at = 0; at < count && taken.size < count; at += 1) {
    const id = `${group}/${at}`;
    if (!taken.has(id)) {
      const { lease, until } = await take(store, id, ttl);
      if (lease) {
        return { lease };
      }
      taken.set(id, until);
    }
  }
  return { until: Math.min(...taken.values()) };
}

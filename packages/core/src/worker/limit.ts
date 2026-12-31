import type { Saved } from '#src/run/record';
import type { Store } from '#src/service/store';
import type { Bag } from '#src/tool/exec';
import type { In } from '#src/tool/schema';
import type { Own, Tools } from '#src/tool/tools';
import { takeone } from '#src/worker/lease';

const cfg = { digits: 15, index: 'rated/', page: 100 } as const;

/** What the `key` of a limit gets. */
export type Queued<TInput, TContext> = {
  readonly input: TInput;
  readonly context: TContext;
};

/**
 * How often one tool may run. All workers must have the same limits.
 *
 * @example
 * ```ts
 * const limits = {
 *   mail: { total: 5, rate: { max: 100, per: 60_000 }, key: ({ input }) => input.customer },
 * };
 * ```
 */
export type Limit<TInput, TContext> = {
  /** How many runs may be active at once in this worker. */
  readonly worker?: number;
  /** How many runs may be active at once in all workers together. One that sleeps or waits is not active. */
  readonly total?: number;
  /** How many runs may start within any `per` milliseconds, in all workers together. Going on after a pause is not a start, but trying again is. */
  readonly rate?: { readonly max: number; readonly per: number };
  /** Gives `total` and `rate` to each value by itself, for example to each customer. */
  key?(run: Queued<TInput, TContext>): string;
};

/** The limits of a worker, by the key of the tool. A number is a limit for this worker only. */
export type Limits<TTools extends Tools<never>, TContext> = {
  readonly [TName in keyof TTools]?:
    | number
    | Limit<In<TTools[TName]['input']>, Own<TContext, TTools[TName]>>;
};

export type LooseLimits = Readonly<Record<string, number | Limit<unknown, Bag> | undefined>>;

/** Whether a run may start: what it holds until it ends, or when to ask again. */
export type Pass =
  | { readonly group: string; readonly leave: () => Promise<void>; readonly until?: never }
  | { readonly group: string; readonly leave?: never; readonly until: number };

/** What all workers together may do. */
export type Gate = {
  readonly enter: (run: Saved) => Promise<Pass>;
  /** Forgets starts that no longer count. */
  readonly clean: () => Promise<void>;
};

function pad(value: number): string {
  return String(Math.ceil(value)).padStart(cfg.digits, '0');
}

function check(name: string, limit: LooseLimits[string]): void {
  const { total = 1, rate } = typeof limit === 'object' ? limit : {};
  for (const count of [total, rate?.max ?? 1]) {
    if (!Number.isInteger(count) || count < 1) {
      throw new Error(`The limit of "${name}" must be a whole number above 0`);
    }
  }
}

// Every start adds a number to its group, with its time. A store lets only one
// process add each number, so the one `max` before it says whether there is
// room, and no lock is needed.
async function begin(
  store: Store,
  group: string,
  { max, per }: { readonly max: number; readonly per: number },
): Promise<number | undefined> {
  const [last] = await store.list(group, { last: 1 });
  const next = last ? Number(last.key.slice(group.length)) + 1 : 0;
  const before = group + pad(next - max);
  const old = next < max ? undefined : await store.get(before);
  const now = Date.now();
  if (typeof old === 'number' && old + per > now) {
    return old + per;
  }
  if (!last) {
    await store.set(`${cfg.index}${pad(now + per)}/${group}`, { group, per });
  }
  if (!(await store.add(group + pad(next), now))) {
    return begin(store, group, { max, per });
  }
  if (old !== undefined) {
    await store.delete(before);
  }
  return undefined;
}

function isgroup(value: unknown): value is { readonly group: string; readonly per: number } {
  return typeof value === 'object' && value !== null && 'group' in value && 'per' in value;
}

async function clean(store: Store): Promise<void> {
  const list = await store.list(cfg.index, { first: cfg.page });
  const now = Date.now();
  const due = list.filter(({ key }) => Number(key.split('/')[1]) <= now);
  for (const { key, value } of due) {
    if (isgroup(value)) {
      const { group, per } = value;
      const [last] = await store.list(group, { last: 1 });
      const until = Number(last?.value ?? 0) + per;
      await (until > now
        ? store.set(`${cfg.index}${pad(until)}/${group}`, value)
        : store.clear(group));
    }
    await store.delete(key);
  }
  if (due.length === cfg.page) {
    await clean(store);
  }
}

/**
 * Holds the limits that all workers share.
 *
 * @param store - Shared by all workers.
 * @param limits - By the key of the tool.
 * @param ttl - Milliseconds after which the place of a process that is gone is free.
 * @returns What decides whether a run may start.
 */
export function createGate(store: Store, limits: LooseLimits, ttl: number): Gate {
  for (const [name, limit] of Object.entries(limits)) {
    check(name, limit);
  }
  return {
    enter: async ({ name, input, status, job }): Promise<Pass> => {
      const limit = limits[name];
      const shared = typeof limit === 'object' ? limit : {};
      const { total, rate } = shared;
      const value = shared.key?.({ input, context: job?.context ?? {} }) ?? '';
      const place = `${encodeURIComponent(name)}/${encodeURIComponent(value)}`;
      const group = `slot/${place}`;
      const slot = total === undefined ? undefined : await takeone(store, group, total, ttl);
      if (slot?.until !== undefined) {
        return { group, until: slot.until };
      }
      async function leave(): Promise<void> {
        await slot?.lease?.release();
      }
      const starts = status !== 'paused' && !job?.answer;
      const until = rate && starts ? await begin(store, `rate/${place}/`, rate) : undefined;
      if (until === undefined) {
        return { group, leave };
      }
      await leave();
      return { group: `rate/${place}`, until };
    },
    clean: async () => clean(store),
  };
}

import type { Services } from '#src/start';
import type { Bag } from '#src/tool/exec';
import type { Part } from '#src/tool/tool';
import type { Tools } from '#src/tool/tools';

const cfg = { timeout: 2000 } as const;

/** One connection of an app, and whether it works. */
export type Check = {
  /** `store`, `cache`, `events`, `history`, `memory/<id of the agent>`, or the name of your own check. */
  readonly id: string;
  readonly ok: boolean;
  /** Whether the app cannot work without it. */
  readonly needed: boolean;
  /** How long it took, in milliseconds. */
  readonly time: number;
  /** What went wrong. It can name hosts, so do not show it to the public. */
  readonly error?: string;
};

/** What `app.health` returns. */
export type Health = {
  /** Whether every check passed. */
  readonly ok: boolean;
  readonly checks: readonly Check[];
};

/** The settings of `app.ready` and `app.health`. */
export type HealthOptions = {
  /** Milliseconds after which a check that has not answered fails. 2000 by default. */
  readonly timeout?: number;
};

/** What an app can tell about its connections. */
export type Vitals = {
  /**
   * Whether the app can take work: the store, the memory of its agents and your
   * own `checks` answer. Without the cache, events or
   * history it still works. Never rejects.
   *
   * @example
   * ```ts
   * const status = (await app.ready()) ? 200 : 503;
   * ```
   */
  ready: (opts?: HealthOptions) => Promise<boolean>;
  /**
   * Checks every connection at the same time, and says which ones work. Models
   * are left out, since asking them costs money. Never rejects.
   *
   * @example
   * ```ts
   * const { ok, checks } = await app.health();
   * if (!ok) log.warn({ checks }, "Something is down");
   * ```
   */
  health: (opts?: HealthOptions) => Promise<Health>;
};

type Probe = {
  readonly id: string;
  readonly needed: boolean;
  readonly run: (signal: AbortSignal) => unknown;
};

export type Sources = Required<Pick<Services, 'store' | 'cache'>> &
  Pick<Services, 'events' | 'checks' | 'history'>;

// Rejects when the time is over.
async function late(signal: AbortSignal): Promise<never> {
  const { promise, reject } = Promise.withResolvers<never>();
  signal.addEventListener('abort', () => {
    reject(signal.reason);
  });
  return promise;
}

// A message has to come back, which proves both ways.
async function echo(events: NonNullable<Sources['events']>, signal: AbortSignal): Promise<void> {
  const topic = `health/${crypto.randomUUID()}`;
  const { promise, resolve } = Promise.withResolvers<boolean>();
  const close = await events.subscribe(topic, () => {
    resolve(true);
  });
  try {
    await events.publish(topic, {});
    await Promise.race([promise, late(signal)]);
  } finally {
    await close();
  }
}

// The memories of all agents, however deep. Agents that share one are checked once.
function memories(parts: readonly Part[]): readonly Probe[] {
  const seen = new Set<unknown>();
  function visit(part: Part): readonly Probe[] {
    if (seen.has(part)) {
      return [];
    }
    seen.add(part);
    const { id, memory, parts: inner = [] } = part;
    const fresh = memory?.check !== undefined && !seen.has(memory);
    seen.add(memory);
    const own = {
      id: `memory/${id}`,
      needed: true,
      run: async (): Promise<unknown> => memory?.check?.(),
    };
    return [...(fresh ? [own] : []), ...inner.flatMap((item) => visit(item))];
  }
  return parts.flatMap((part) => visit(part));
}

async function probe({ id, needed, run }: Probe, timeout: number): Promise<Check> {
  const stop = new AbortController();
  const timer = setTimeout(() => {
    stop.abort(new Error(`No answer within ${timeout} ms`));
  }, timeout);
  const from = performance.now();
  async function work(): Promise<void> {
    await run(stop.signal);
  }
  const [res] = await Promise.allSettled([Promise.race([work(), late(stop.signal)])]);
  clearTimeout(timer);
  const check = { id, needed, time: Math.round(performance.now() - from) };
  if (res.status === 'fulfilled') {
    return { ...check, ok: true };
  }
  const reason: unknown = res.reason;
  return { ...check, ok: false, error: reason instanceof Error ? reason.message : String(reason) };
}

export function vitals(
  { store, cache, events, checks, history }: Sources,
  tools: Tools<Bag>,
): Vitals {
  const talk = events && {
    id: 'events',
    needed: false,
    run: async (signal: AbortSignal): Promise<void> => echo(events, signal),
  };
  const probes: readonly Probe[] = [
    { id: 'store', needed: true, run: async () => store.get('health') },
    { id: 'cache', needed: false, run: async () => cache.get('health') },
    ...(talk ? [talk] : []),
    ...(history ? [{ id: 'history', needed: false, run: history.check }] : []),
    ...memories(Object.values(tools)),
    ...Object.entries(checks ?? {}).map(([id, run]) => ({ id, needed: true, run })),
  ];
  async function all(list: readonly Probe[], opts: HealthOptions = {}): Promise<Health> {
    const { timeout = cfg.timeout } = opts;
    const done = await Promise.all(list.map(async (item) => probe(item, timeout)));
    return { ok: done.every(({ ok }) => ok), checks: done };
  }
  const res: Vitals = {
    ready: async (opts) => {
      const needed = probes.filter((item) => item.needed);
      const { ok } = await all(needed, opts);
      return ok;
    },
    health: async (opts) => all(probes, opts),
  };
  return res;
}

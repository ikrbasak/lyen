import { setTimeout as sleep } from 'node:timers/promises';
import { part, size, text } from '#src/data';
import { gateway, retreat } from '#src/discord/gateway';
import type { Line } from '#src/discord/gateway';
import { PlatformError } from '#src/error';

const cfg = {
  // One session in five seconds for each key. A bit more, because the network is not always as fast.
  // https://docs.discord.com/developers/events/gateway#sharding-max-concurrency
  every: 5500,
  // A bot that begins more sessions than it may in a day loses its token. Others may count too.
  reserve: 10,
  few: 'gateway 4011',
} as const;

/** How the servers of a large bot are spread over connections. */
export type Shards = {
  /** How many parts there are. Each can have 2500 servers at most. */
  readonly count: number;
  /** The parts that this process connects, from 0. All by default. Direct messages come to 0. */
  readonly own?: readonly number[];
};

type Wire = Omit<Line, 'shard' | 'where'> & {
  /** Asks Discord where to connect. */
  readonly ask: () => Promise<unknown>;
  readonly shards: Shards | undefined;
};

type Start = {
  readonly url: string;
  readonly count: number;
  /** How many sessions may begin at once. */
  readonly width: number;
  /** How many milliseconds to wait until a session may begin. */
  readonly wait: number;
};

function least(value: unknown, key: string): number {
  return Math.max(1, size(value, key));
}

// https://docs.discord.com/developers/events/gateway#get-gateway-bot
function startof(data: unknown): Start {
  const limit = part(data, 'session_start_limit');
  const left = text(limit, 'remaining');
  const over = left !== '' && Number(left) <= cfg.reserve;
  return {
    url: text(data, 'url'),
    count: least(data, 'shards'),
    width: least(limit, 'max_concurrency'),
    wait: over ? least(limit, 'reset_after') : 0,
  };
}

// Throws if the numbers make no sense, which Discord would only say later.
export function checked({ count, own = [] }: Shards): void {
  const wrong = own.some((shard) => !Number.isInteger(shard) || shard < 0 || shard >= count);
  if (!Number.isInteger(count) || count < 1 || wrong) {
    throw new TypeError('Discord needs a `count` of at least 1, and shards from 0 to below it');
  }
}

// Asks until there is an answer, unless the token is wrong.
async function first({ ask, signal, log }: Wire): Promise<Start | undefined> {
  for (let fails = 1; !signal.aborted; fails += 1) {
    try {
      return startof(await ask());
    } catch (error) {
      if (error instanceof PlatformError && error.reason === 'unauthorized') {
        throw error;
      }
      log.warn({ err: error }, 'Discord does not say where to connect');
      await retreat(fails, signal);
    }
  }
  return undefined;
}

type Pace = {
  readonly width: number;
  /** When the next session may begin, for each key. */
  readonly free: Map<number, number>;
};

/** Waits until a shard may begin a session, and resolves to where. */
type Gate = (shard: number) => Promise<string>;

function gateof({ ask, log, signal }: Wire, { width, free }: Pace): Gate {
  async function turn(shard: number): Promise<void> {
    const key = shard % width;
    const time = Math.max(Date.now(), free.get(key) ?? 0);
    free.set(key, time + cfg.every);
    await sleep(time - Date.now(), undefined, { signal });
  }
  return async (shard) => {
    for (;;) {
      await turn(shard);
      const { url, wait } = startof(await ask());
      if (wait === 0) {
        return url;
      }
      log.warn({ shard, wait }, 'The bot has begun too many sessions today, so it waits');
      await sleep(wait, undefined, { signal });
    }
  };
}

// Holds all connections, until one fails for good.
async function hold(wire: Wire, { count, own }: Shards, pace: Pace): Promise<void> {
  const ends = new AbortController();
  const signal = AbortSignal.any([wire.signal, ends.signal]);
  const gate = gateof({ ...wire, signal }, pace);
  const all = own ?? Array.from({ length: count }, (_item, shard) => shard);
  const lines = all.map(async (shard) =>
    gateway({ ...wire, signal, shard: [shard, count], where: async () => gate(shard) }),
  );
  try {
    await Promise.all(lines);
  } finally {
    ends.abort();
    await Promise.allSettled(lines);
  }
}

/**
 * Stays connected to Discord with as many connections as the bot needs. If nobody said how many,
 * Discord does, and is asked again when the bot has got too large for them.
 *
 * @param wire - Who connects, and who hears the events.
 */
export async function connectall(wire: Wire): Promise<void> {
  const free = new Map<number, number>();
  const now: { count: number; error?: PlatformError } = { count: 0 };
  for (;;) {
    const start = await first(wire);
    if (!start) {
      return;
    }
    const { count, width } = start;
    // The same number again would only fail again.
    if (now.error && count <= now.count) {
      throw now.error;
    }
    try {
      await hold(wire, wire.shards ?? { count }, { width, free });
      return;
    } catch (error) {
      if (!(error instanceof PlatformError) || error.code !== cfg.few || wire.shards) {
        throw error;
      }
      Object.assign(now, { count, error });
      wire.log.warn({ count }, 'The bot needs more connections to Discord');
    }
  }
}

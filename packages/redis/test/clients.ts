import { randomUUID } from 'node:crypto';
import { env } from 'node:process';
import { createClient } from 'redis';
import { redis } from '#src/index';
import type { Redis } from '#src/index';

export function ignore(): void {
  // The command that was running rejects too.
}

type Server = {
  readonly send: (...args: string[]) => Promise<unknown>;
  readonly db: Redis;
  /** Connects again, as another process would. */
  readonly again: () => Promise<Redis>;
} & AsyncDisposable;

// Uses names of its own, and removes them at the end of the test.
export async function open(): Promise<Server> {
  const prefix = `lyen-${randomUUID()}`;
  const ends: (() => Promise<void>)[] = [];
  async function add(): Promise<Pick<Server, 'send' | 'db'>> {
    const client = createClient({ url: env.REDIS_URL ?? '' });
    client.on('error', ignore);
    await client.connect();
    const db = redis(client, { prefix });
    ends.push(async () => {
      await db.close();
      await client.close();
    });
    return { send: async (...args) => client.sendCommand(args), db };
  }
  const first = await add();
  const res: Server = {
    ...first,
    again: async () => {
      const { db } = await add();
      return db;
    },
    [Symbol.asyncDispose]: async () => {
      const keys = await first.send('KEYS', `*${prefix}*`);
      await first.send('DEL', 'none', ...(Array.isArray(keys) ? keys.map(String) : []));
      await Promise.all(ends.map(async (end) => end()));
    },
  };
  return res;
}

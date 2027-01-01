import type { Cache, Events, Store } from '@lyen/core';
import { cache } from '#src/cache';
import type { Client, Send } from '#src/client';
import { events } from '#src/events';
import { store } from '#src/store';

/** The services of a Lyen app, kept in one Redis server. */
export type Redis = {
  readonly store: Store;
  readonly cache: Cache;
  /** Opens a second connection at the first subscription. */
  readonly events: Events;
  /** Closes the connection of `events`. Stop workers first, and close the client after. */
  close(): Promise<void>;
};

/** The settings of {@link redis}. */
export type RedisOptions = {
  /** What every key and channel starts with. Apps that share a server need different ones. `lyen` by default. */
  readonly prefix?: string;
};

/**
 * Keeps the runs, cache and events of an app in Redis, so that workers on many
 * machines share them.
 *
 * @param client - Your own connected `redis` client. You close it yourself.
 * @param opts - How to name the keys.
 * @returns A store, a cache and events.
 *
 * @example
 * ```ts
 * const client = await createClient({ url }).connect();
 * const db = redis(client);
 * const app = start({ agents: { chat }, store: db.store, cache: db.cache, events: db.events, log });
 * ```
 */
export function redis(client: Client, opts: RedisOptions = {}): Redis {
  const { prefix = 'lyen' } = opts;
  const send: Send = async (...args) => client.sendCommand(args.map(String));
  return {
    store: store(send, prefix),
    cache: cache(send, prefix),
    ...events(client, send, prefix),
  };
}

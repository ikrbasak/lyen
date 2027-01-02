import type { Archive, Cache, Events, Store } from '@lyen/core';
import { archive, archiveTables } from '#src/archive';
import { cache, cacheTable } from '#src/cache';
import { events } from '#src/events';
import { setup } from '#src/pool';
import type { Pool } from '#src/pool';
import { store, storeTable } from '#src/store';

/** The services of a Lyen app, kept in one Postgres database. */
export type Postgres = {
  readonly store: Store;
  readonly cache: Cache;
  /** For `createHistory`. */
  readonly archive: Archive;
  /** Holds one connection of the pool from the first subscription on. */
  readonly events: Events;
  /** Gives back the connection of `events`. Stop workers first, and end the pool after. */
  close(): Promise<void>;
};

/**
 * Keeps the runs, cache and events of an app in Postgres, so that workers on
 * many machines share them. Creates the tables, whose names start with `lyen_`.
 * Rejects if the database cannot be reached.
 *
 * @param pool - Your own `pg` pool, with room for at least two connections. You end it yourself.
 * @returns A store, a cache, an archive and events.
 *
 * @example
 * ```ts
 * const pool = new pg.Pool({ connectionString });
 * const db = await postgres(pool);
 * const app = start({ agents: { chat }, store: db.store, cache: db.cache, events: db.events, log });
 * ```
 */
export async function postgres(pool: Pool): Promise<Postgres> {
  await setup(pool, storeTable + cacheTable + archiveTables);
  return {
    store: store(pool),
    cache: cache(pool),
    archive: archive(pool),
    ...events(pool),
  };
}

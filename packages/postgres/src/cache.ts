import type { Cache } from '@lyen/core';
import { read, write } from '#src/json';
import type { Pool } from '#src/pool';

// Unlogged tables are faster and are emptied by a crash, which a cache can afford.
export const cacheTable = `
  CREATE UNLOGGED TABLE IF NOT EXISTS lyen_cache (
    key text PRIMARY KEY, value text NOT NULL, until timestamptz NOT NULL
  );
  CREATE INDEX IF NOT EXISTS lyen_cache_until ON lyen_cache (until);
`;

// Each write removes a few old values. It skips those that another write is
// removing, so that two writes never wait for each other.
const set = `
  WITH old AS (
    SELECT key FROM lyen_cache WHERE until <= now() AND key <> $1
    ORDER BY until LIMIT 100 FOR UPDATE SKIP LOCKED
  ), gone AS (
    DELETE FROM lyen_cache USING old WHERE lyen_cache.key = old.key
  )
  INSERT INTO lyen_cache VALUES ($1, $2, now() + $3 * interval '1 millisecond')
  ON CONFLICT (key) DO UPDATE SET value = excluded.value, until = excluded.until
`;

const clean = `
  WITH old AS (
    SELECT key FROM lyen_cache WHERE until <= now() ORDER BY until LIMIT $1 FOR UPDATE SKIP LOCKED
  )
  DELETE FROM lyen_cache USING old WHERE lyen_cache.key = old.key RETURNING lyen_cache.key
`;

export function cache(pool: Pool): Cache {
  const res: Cache = {
    get: async (key) => {
      const { rows } = await pool.query(
        'SELECT value FROM lyen_cache WHERE key = $1 AND until > now()',
        [key],
      );
      return read(rows[0]?.value);
    },
    set: async (key, value, ttl) => {
      await pool.query(set, [key, write(value), ttl]);
    },
    delete: async (key) => {
      await pool.query('DELETE FROM lyen_cache WHERE key = $1', [key]);
    },
    clean: async (first) => {
      const { rows } = await pool.query(clean, [first]);
      return rows.length;
    },
  };
  return res;
}

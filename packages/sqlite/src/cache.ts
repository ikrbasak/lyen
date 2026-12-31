import type { DatabaseSync } from 'node:sqlite';
import type { Cache } from '@lyen/core';
import { read, write } from '#src/json';

const table = `
  CREATE TABLE IF NOT EXISTS lyen_cache (key TEXT PRIMARY KEY, value TEXT, until REAL) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS lyen_cache_until ON lyen_cache (until);
`;

export function cache(db: DatabaseSync): Cache {
  db.exec(table);
  const sql = {
    get: db.prepare('SELECT value FROM lyen_cache WHERE key = ? AND until > ?'),
    set: db.prepare('INSERT OR REPLACE INTO lyen_cache VALUES (?, ?, ?)'),
    delete: db.prepare('DELETE FROM lyen_cache WHERE key = ?'),
    clean: db.prepare('DELETE FROM lyen_cache WHERE until <= ?'),
    some: db.prepare(`
      DELETE FROM lyen_cache WHERE key IN (
        SELECT key FROM lyen_cache WHERE until <= ? ORDER BY until LIMIT ?
      )
    `),
  };
  const res: Cache = {
    get: async (key) => read(sql.get.get(key, Date.now())?.value),
    set: async (key, value, ttl) => {
      const now = Date.now();
      sql.clean.run(now);
      sql.set.run(key, write(value), now + ttl);
    },
    delete: async (key) => {
      sql.delete.run(key);
    },
    clean: async (first) => Number(sql.some.run(Date.now(), first).changes),
  };
  return res;
}

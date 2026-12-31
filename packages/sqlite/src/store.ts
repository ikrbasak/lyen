import type { DatabaseSync } from 'node:sqlite';
import type { Store } from '@lyen/core';
import { read, write } from '#src/json';

const table = `
  CREATE TABLE IF NOT EXISTS lyen_store (key TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID
`;

// A range uses the index, unlike LIKE, and has no wildcards. No text sorts after U+10FFFF.
const within = 'key >= :prefix AND key < :prefix || char(1114111)';
const range = `SELECT key, value FROM lyen_store WHERE ${within} AND key > :after`;

export function store(db: DatabaseSync): Store {
  db.exec(table);
  const sql = {
    get: db.prepare('SELECT value FROM lyen_store WHERE key = ?'),
    set: db.prepare('INSERT OR REPLACE INTO lyen_store VALUES (?, ?)'),
    add: db.prepare('INSERT OR IGNORE INTO lyen_store VALUES (?, ?)'),
    delete: db.prepare('DELETE FROM lyen_store WHERE key = ?'),
    clear: db.prepare(`DELETE FROM lyen_store WHERE ${within}`),
    first: db.prepare(`${range} ORDER BY key LIMIT :count`),
    last: db.prepare(`${range} ORDER BY key DESC LIMIT :count`),
  };
  const res: Store = {
    get: async (key) => read(sql.get.get(key)?.value),
    set: async (key, value) => {
      sql.set.run(key, write(value));
    },
    add: async (key, value) => Number(sql.add.run(key, write(value)).changes) > 0,
    delete: async (key) => {
      sql.delete.run(key);
    },
    clear: async (prefix) => {
      sql.clear.run({ prefix });
    },
    list: async (prefix, { after = '', first, last } = {}) => {
      const rows =
        last === undefined
          ? sql.first.all({ prefix, after, count: first ?? -1 })
          : sql.last.all({ prefix, after, count: last }).toReversed().slice(0, first);
      return rows.map(({ key, value }) => ({ key: String(key), value: read(value) }));
    },
  };
  return res;
}

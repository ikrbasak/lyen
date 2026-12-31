import type { Store } from '@lyen/core';
import { read, write } from '#src/json';
import type { Pool } from '#src/pool';

// "C" sorts by character, whatever the language of the database is.
export const storeTable = `
  CREATE TABLE IF NOT EXISTS lyen_store (key text COLLATE "C" PRIMARY KEY, value text NOT NULL);
`;

// A range uses the index, unlike LIKE, and has no wildcards. No text sorts after U+10FFFF.
const within = 'key >= $1 AND key < $1 || chr(1114111)';
const range = `SELECT key, value FROM lyen_store WHERE ${within} AND key > $2`;

export function store(pool: Pool): Store {
  const res: Store = {
    get: async (key) => {
      const { rows } = await pool.query('SELECT value FROM lyen_store WHERE key = $1', [key]);
      return read(rows[0]?.value);
    },
    set: async (key, value) => {
      await pool.query(
        'INSERT INTO lyen_store VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
        [key, write(value)],
      );
    },
    add: async (key, value) => {
      const { rows } = await pool.query(
        'INSERT INTO lyen_store VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING key',
        [key, write(value)],
      );
      return rows.length > 0;
    },
    delete: async (key) => {
      await pool.query('DELETE FROM lyen_store WHERE key = $1', [key]);
    },
    clear: async (prefix) => {
      await pool.query(`DELETE FROM lyen_store WHERE ${within}`, [prefix]);
    },
    list: async (prefix, { after = '', first, last } = {}) => {
      const order = last === undefined ? 'ASC' : 'DESC';
      const { rows } = await pool.query(`${range} ORDER BY key ${order} LIMIT $3`, [
        prefix,
        after,
        last ?? first,
      ]);
      const sorted = last === undefined ? rows : rows.toReversed().slice(0, first);
      return sorted.map(({ key, value }) => ({ key: String(key), value: read(value) }));
    },
  };
  return res;
}

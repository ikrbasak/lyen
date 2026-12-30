import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import type { Match, Vector, Vectors } from '@lyen/core';
import { read } from '#src/json';

const table = `
  CREATE TABLE IF NOT EXISTS lyen_vectors (id TEXT PRIMARY KEY, data TEXT, vector BLOB)
`;

function isdata(value: unknown): value is Vector['data'] {
  return typeof value === 'object' && value !== null;
}

// Of length one, so that a query only multiplies.
function unit(vector: readonly number[]): Float32Array {
  const size = Math.hypot(...vector);
  return Float32Array.from(vector, (value) => (size === 0 ? 0 : value / size));
}

function floats(blob: SQLOutputValue | undefined): Float32Array {
  if (!(blob instanceof Uint8Array)) {
    return new Float32Array();
  }
  const size = Float32Array.BYTES_PER_ELEMENT;
  // Numbers can only be read in place from an address that is a multiple of their size.
  const bytes = blob.byteOffset % size === 0 ? blob : new Uint8Array(blob);
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / size);
}

function dot(left: Float32Array, right: Float32Array): number {
  if (left.length !== right.length) {
    throw new Error(`Vectors of length ${left.length} and ${right.length} cannot be compared`);
  }
  let sum = 0;
  for (let at = 0; at < left.length; at += 1) {
    sum += (left[at] ?? 0) * (right[at] ?? 0);
  }
  return sum;
}

// Compares names, types and values as JSON sees them, so 1, "1" and true stay different.
const fits = `
  NOT EXISTS (
    SELECT 1 FROM json_each(:where) AS want WHERE NOT EXISTS (
      SELECT 1 FROM json_each(data) AS has
      WHERE has.key = want.key AND has.type = want.type AND has.atom = want.atom
    )
  )
`;

export function vectors(db: DatabaseSync): Vectors {
  db.exec(table);
  const sql = {
    set: db.prepare('INSERT OR REPLACE INTO lyen_vectors VALUES (?, ?, ?)'),
    all: db.prepare('SELECT id, data, vector FROM lyen_vectors'),
    some: db.prepare(`SELECT id, data, vector FROM lyen_vectors WHERE ${fits}`),
    delete: db.prepare(`DELETE FROM lyen_vectors WHERE ${fits}`),
  };
  const res: Vectors = {
    set: async (items) => {
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const { id, vector, data } of items) {
          sql.set.run(id, JSON.stringify(data), new Uint8Array(unit(vector).buffer));
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    find: async ({ vector, top, where = {} }) => {
      const wanted = unit(vector);
      const any = Object.keys(where).length === 0;
      const rows = any ? sql.all.iterate() : sql.some.iterate({ where: JSON.stringify(where) });
      const found: { id: string; data: SQLOutputValue | undefined; score: number }[] = [];
      for (const { id, data, vector: blob } of rows) {
        found.push({ id: String(id), data, score: dot(floats(blob), wanted) });
      }
      return found
        .toSorted((left, right) => right.score - left.score)
        .slice(0, top)
        .map(({ id, data, score }): Match => {
          const values = read(data);
          return { id, score, data: isdata(values) ? values : {} };
        });
    },
    delete: async (where) => {
      sql.delete.run({ where: JSON.stringify(where) });
    },
  };
  return res;
}

import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import type { Match, Vector, Vectors } from '@lyen/core';
import { read } from '#src/json';

const table = `
  CREATE TABLE IF NOT EXISTS lyen_vectors (id TEXT PRIMARY KEY, data TEXT, vector BLOB)
`;

type Data = Vector['data'];

function isdata(value: unknown): value is Data {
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

// Compares JSON, so that 1, "1" and true stay different.
function filter(where: Data): { readonly text: string; readonly args: readonly string[] } {
  const list = Object.entries(where);
  const text = list.map(() => 'AND data -> ? = ?').join(' ');
  return { text, args: list.flatMap(([key, value]) => [key, JSON.stringify(value)]) };
}

export function vectors(db: DatabaseSync): Vectors {
  db.exec(table);
  const insert = db.prepare('INSERT OR REPLACE INTO lyen_vectors VALUES (?, ?, ?)');
  const res: Vectors = {
    set: async (items) => {
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const { id, vector, data } of items) {
          insert.run(id, JSON.stringify(data), new Uint8Array(unit(vector).buffer));
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    find: async ({ vector, top, where = {} }) => {
      const wanted = unit(vector);
      const { text, args } = filter(where);
      const rows = db.prepare(`SELECT id, data, vector FROM lyen_vectors WHERE 1 ${text}`);
      const found: { id: string; data: SQLOutputValue | undefined; score: number }[] = [];
      for (const { id, data, vector: blob } of rows.iterate(...args)) {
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
      const { text, args } = filter(where);
      db.prepare(`DELETE FROM lyen_vectors WHERE 1 ${text}`).run(...args);
    },
  };
  return res;
}

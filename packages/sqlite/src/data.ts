import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import type { Vector } from '@lyen/core';
import { read } from '#src/json';

function isdata(value: unknown): value is Vector['data'] {
  return typeof value === 'object' && value !== null;
}

export function values(text: SQLOutputValue | undefined): Vector['data'] {
  const data = read(text);
  return isdata(data) ? data : {};
}

// Compares names, types and values as JSON sees them, so 1, "1" and true stay different.
export const fits = `
  NOT EXISTS (
    SELECT 1 FROM json_each(:where) AS want WHERE NOT EXISTS (
      SELECT 1 FROM json_each(data) AS has
      WHERE has.key = want.key AND has.type = want.type AND has.atom = want.atom
    )
  )
`;

// All of it is saved, or nothing.
export function transact(db: DatabaseSync, fn: () => void): void {
  db.exec('BEGIN IMMEDIATE');
  try {
    fn();
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

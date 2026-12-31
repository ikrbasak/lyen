import { randomUUIDv7 } from 'node:crypto';

// For ids that are saved. They sort by time, which keeps the indexes of databases small and quick.
export function newid(): string {
  return randomUUIDv7();
}

import { randomUUIDv7 } from 'node:crypto';

// Where the time of a UUID ends, and where 12 random bits follow that may hold a number instead.
const cfg = { time: 13, from: 15, to: 18, digits: 3, radix: 16 } as const;

// For ids that are saved. They sort by time, which keeps the indexes of databases small and quick.
export function newid(): string {
  return randomUUIDv7();
}

/**
 * Makes ids that also sort if they are from the same millisecond, unless there are more than 4096.
 *
 * @returns A function that gives the next id.
 */
export function ordered(): () => string {
  const last = { time: '', count: 0 };
  return () => {
    const id = newid();
    const time = id.slice(0, cfg.time);
    last.count = time === last.time ? last.count + 1 : 0;
    last.time = time;
    const part = last.count.toString(cfg.radix).padStart(cfg.digits, '0').slice(-cfg.digits);
    return id.slice(0, cfg.from) + part + id.slice(cfg.to);
  };
}

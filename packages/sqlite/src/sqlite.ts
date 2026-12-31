import { DatabaseSync } from 'node:sqlite';
import type { Cache, Keywords, Store, Vectors } from '@lyen/core';
import { cache } from '#src/cache';
import { keywords } from '#src/keywords';
import { store } from '#src/store';
import { vectors } from '#src/vectors';

/** The services of a Lyen app, kept in one SQLite database. */
export type Sqlite = {
  readonly store: Store;
  readonly cache: Cache;
  readonly vectors: Vectors;
  readonly keywords: Keywords;
  /** Closes the database. Stop workers first. */
  close(): void;
};

// Readers and writers do not block each other, and a write waits for others
// instead of failing.
const setup = `
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA busy_timeout = 5000;
`;

/**
 * Opens a database and creates the tables, whose names start with `lyen_`. It
 * can be shared by several processes on one machine. Throws if the file cannot
 * be opened.
 *
 * @param path - The file, or `:memory:`.
 * @returns A store, a cache, vectors and keywords.
 *
 * @example
 * ```ts
 * const db = sqlite("app.db");
 * const app = start({ agents: { chat }, store: db.store, cache: db.cache, log });
 * ```
 */
export function sqlite(path: string): Sqlite {
  // The keyword index has rows with numbers too large for a `number`, which Node
  // reports after any later write.
  const db = new DatabaseSync(path, { readBigInts: true });
  db.exec(setup);
  const res: Sqlite = {
    store: store(db),
    cache: cache(db),
    vectors: vectors(db),
    keywords: keywords(db),
    close: () => {
      db.close();
    },
  };
  return res;
}

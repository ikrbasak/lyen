import { randomUUID } from 'node:crypto';
import { env } from 'node:process';
import { Pool } from 'pg';
import { postgres } from '#src/index';
import type { Postgres } from '#src/index';

export function ignore(): void {
  // The query that was running rejects too.
}

// Uses an index even for a few rows, and acts like version 0.8 of the extension.
const options = '-c enable_seqscan=off -c hnsw.iterative_scan=off';

type Database = {
  readonly pool: Pool;
  readonly db: Postgres;
  /** Connects again, as another process would. */
  readonly again: () => Promise<Postgres>;
} & AsyncDisposable;

// Creates an empty database, which is removed at the end of the test.
export async function open(): Promise<Database> {
  const url = new URL(env.POSTGRES_URL ?? '');
  const admin = new Pool({ connectionString: url.href, max: 1 });
  const name = `lyen_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE DATABASE ${name}`);
  url.pathname = name;
  const all: { readonly pool: Pool; readonly db: Postgres }[] = [];
  async function add(): Promise<{ readonly pool: Pool; readonly db: Postgres }> {
    const pool = new Pool({ connectionString: url.href, options });
    pool.on('error', ignore);
    const one = { pool, db: await postgres(pool) };
    all.push(one);
    return one;
  }
  const res: Database = {
    ...(await add()),
    again: async () => {
      const { db } = await add();
      return db;
    },
    [Symbol.asyncDispose]: async () => {
      await Promise.all(all.map(async ({ db }) => db.close()));
      await Promise.all(all.map(async ({ pool }) => pool.end()));
      await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
  return res;
}

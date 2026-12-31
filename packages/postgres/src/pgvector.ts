import type { Match, Vector, Vectors } from '@lyen/core';
import { read } from '#src/json';
import { setup } from '#src/pool';
import type { Client, Pool } from '#src/pool';

/** The settings of {@link pgvector}. */
export type PgvectorOptions = {
  /** How many numbers each vector has, which depends on the embedding model. */
  readonly size: number;
  /** Where to keep them. Use one table per embedding model. `lyen_vectors` by default. */
  readonly table?: string;
};

// The longest vectors that an index takes. Half precision allows twice the length.
const cfg = { full: 2000, half: 4000 } as const;

function isdata(value: unknown): value is Vector['data'] {
  return typeof value === 'object' && value !== null;
}

function quote(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

function create(table: string, type: string, size: number): string {
  const own = quote(table);
  const index = `
    CREATE INDEX IF NOT EXISTS ${quote(`${table}_vector`)} ON ${own}
    USING hnsw (vector ${type}_cosine_ops);
  `;
  return `
    CREATE EXTENSION IF NOT EXISTS vector;
    CREATE TABLE IF NOT EXISTS ${own} (
      id text PRIMARY KEY, data jsonb NOT NULL, vector ${type}(${size}) NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ${quote(`${table}_data`)} ON ${own} USING gin (data jsonb_path_ops);
    ${size > cfg.half ? '' : index}
  `;
}

type Found = Awaited<ReturnType<Pool['query']>>;

// The query rejects too. Without a listener, a lost connection would end the process.
function ignore(): void {
  // Nothing to do.
}

// After an error, this rolls back. Returns whether the connection still works.
async function finish(client: Client): Promise<boolean> {
  try {
    await client.query('COMMIT');
    return true;
  } catch {
    return false;
  }
}

// Version 0.8 has this setting off, and then the index finds at most 40 vectors.
async function scan(pool: Pool, sql: string, values: unknown[]): Promise<Found> {
  const client = await pool.connect();
  client.on('error', ignore);
  try {
    await client.query('BEGIN; SET LOCAL hnsw.iterative_scan = strict_order');
    return await client.query(sql, values);
  } finally {
    const works = await finish(client);
    client.off('error', ignore);
    client.release(!works);
  }
}

/**
 * Finds things by meaning in Postgres, with version 0.8 or later of its
 * `vector` extension. Creates the extension, the table and its indexes. Without
 * `where` the closest vectors come from an index, which is fast and may miss a
 * few. With `where`, every vector that fits is compared.
 *
 * @param pool - Your own `pg` pool.
 * @param opts - The length of the vectors, and where to keep them.
 * @returns Vectors for `createMemory` or `createSearch`.
 *
 * @example
 * ```ts
 * const vectors = await pgvector(pool, { size: 1536 });
 * const memory = createMemory({ store: db.store, recall: { embedder, vectors } });
 * ```
 */
export async function pgvector(pool: Pool, opts: PgvectorOptions): Promise<Vectors> {
  const { size, table = 'lyen_vectors' } = opts;
  const type = size > cfg.full ? 'halfvec' : 'vector';
  const own = quote(table);
  await setup(pool, create(table, type, size));

  const closest = (from: string): string => `
    SELECT id, data::text AS data, 1 - (vector <=> $1::${type}) AS score
    FROM ${from} ORDER BY vector <=> $1::${type} LIMIT $2
  `;
  const sql = {
    set: `
      INSERT INTO ${own}
      SELECT item->>'id', (item->>'data')::jsonb, (item->>'vector')::${type}
      FROM json_array_elements($1::json) AS item
      ON CONFLICT (id) DO UPDATE SET data = excluded.data, vector = excluded.vector
    `,
    all: closest(own),
    some: `
      WITH fits AS MATERIALIZED (SELECT * FROM ${own} WHERE data @> $3::jsonb)
      ${closest('fits')}
    `,
    delete: `DELETE FROM ${own} WHERE data @> $1::jsonb`,
  };

  const res: Vectors = {
    set: async (items) => {
      // Postgres takes an id once per write. Sorted, two writes cannot block each other.
      const unique = [...new Map(items.map((item) => [item.id, item])).values()];
      const sorted = unique.toSorted((left, right) => (left.id < right.id ? -1 : 1));
      await pool.query(sql.set, [JSON.stringify(sorted)]);
    },
    find: async ({ vector, top, where = {} }) => {
      const values = [JSON.stringify(vector), top];
      const any = Object.keys(where).length === 0;
      const { rows } = any
        ? await scan(pool, sql.all, values)
        : await pool.query(sql.some, [...values, JSON.stringify(where)]);
      return rows.map(({ id, data, score }): Match => {
        const kept = read(data);
        return { id: String(id), score: Number(score), data: isdata(kept) ? kept : {} };
      });
    },
    check: async () => {
      await pool.query(`SELECT id FROM ${own} LIMIT 1`);
    },
    delete: async (where) => {
      await pool.query(sql.delete, [JSON.stringify(where)]);
    },
  };
  return res;
}

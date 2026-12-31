import { words } from '@lyen/core';
import type { Keywords, Match } from '@lyen/core';
import { quote, unique, values } from '#src/data';
import { setup } from '#src/pool';
import type { Pool } from '#src/pool';

/** The settings of {@link keywords}. */
export type KeywordsOptions = {
  /** Where to keep them. `lyen_keywords` by default. */
  readonly table?: string;
};

function create(table: string): string {
  const own = quote(table);
  return `
    CREATE TABLE IF NOT EXISTS ${own} (
      id text PRIMARY KEY, data jsonb NOT NULL, words tsvector NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ${quote(`${table}_data`)} ON ${own} USING gin (data jsonb_path_ops);
    CREATE INDEX IF NOT EXISTS ${quote(`${table}_words`)} ON ${own} USING gin (words);
  `;
}

// Postgres would cut some languages and codes in its own way, which also depends
// on the locale of the database, so it gets words that are already cut. A word
// has only letters and digits, so nothing in it can end the quotes.
function lexemes(text: string): string {
  return words(text)
    .map((word, at) => `'${word}':${at + 1}`)
    .join(' ');
}

// Postgres does not count rare words more, so each word gets a weight here.
function search(from: string): string {
  return `
    WITH hits AS MATERIALIZED (${from}),
    ranks AS (
      SELECT id, word, ts_rank(words, quote_literal(word)::tsquery, 1) AS rank
      FROM unnest($2::text[]) AS word JOIN hits ON words @@ quote_literal(word)::tsquery
    ),
    weights AS (
      SELECT word, ln(1 + (SELECT count(*) FROM hits)::float8 / count(*)) AS weight
      FROM ranks GROUP BY word
    ),
    scores AS (
      SELECT id, sum(rank * weight) AS score FROM ranks JOIN weights USING (word) GROUP BY id
      ORDER BY score DESC, id LIMIT $3
    )
    SELECT id, data::text AS data, score FROM scores JOIN hits USING (id) ORDER BY score DESC, id
  `;
}

/**
 * Finds texts by their words with the full-text search of Postgres. Creates the
 * table and its indexes. Every text with one of the words is read to sort them,
 * so a query with words that are in most of a million texts is slow.
 *
 * @param pool - Your own `pg` pool.
 * @param opts - Where to keep them.
 * @returns Keywords for `createSearch`.
 *
 * @example
 * ```ts
 * const docs = createSearch({ embedder, vectors, keywords: await keywords(pool) });
 * ```
 */
export async function keywords(pool: Pool, opts: KeywordsOptions = {}): Promise<Keywords> {
  const { table = 'lyen_keywords' } = opts;
  const own = quote(table);
  await setup(pool, create(table));

  const found = `SELECT id, data, words FROM ${own} WHERE words @@ $1::tsquery`;
  const sql = {
    set: `
      INSERT INTO ${own}
      SELECT item->>'id', (item->>'data')::jsonb, (item->>'words')::tsvector
      FROM json_array_elements($1::json) AS item
      ON CONFLICT (id) DO UPDATE SET data = excluded.data, words = excluded.words
    `,
    all: search(found),
    some: search(`${found} AND data @> $4::jsonb`),
    delete: `DELETE FROM ${own} WHERE data @> $1::jsonb`,
  };

  const res: Keywords = {
    set: async (items) => {
      const rows = unique(items).map(({ id, text, data }) => ({ id, data, words: lexemes(text) }));
      await pool.query(sql.set, [JSON.stringify(rows)]);
    },
    find: async ({ text, top, where = {} }) => {
      const list = [...new Set(words(text))];
      if (list.length === 0) {
        return [];
      }
      const args = [list.map((word) => `'${word}'`).join(' | '), list, top];
      const { rows } =
        Object.keys(where).length === 0
          ? await pool.query(sql.all, args)
          : await pool.query(sql.some, [...args, JSON.stringify(where)]);
      return rows.map(({ id, data, score }): Match => ({
        id: String(id),
        score: Number(score),
        data: values(data),
      }));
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

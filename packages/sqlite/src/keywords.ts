import type { DatabaseSync } from 'node:sqlite';
import { words } from '@lyen/core';
import type { Keywords, Match } from '@lyen/core';
import { fits, transact, values } from '#src/data';

// The index keeps no text. Its `ascii` tokenizer only cuts at the spaces that
// are put between the words, so all languages are cut by `words` alone.
const table = `
  CREATE TABLE IF NOT EXISTS lyen_keywords (key INTEGER PRIMARY KEY, id TEXT UNIQUE, data TEXT);
  CREATE VIRTUAL TABLE IF NOT EXISTS lyen_words
  USING fts5(words, content='', contentless_delete=1, tokenize='ascii');
`;

const match = `
  SELECT id, data, -bm25(lyen_words) AS score
  FROM lyen_words JOIN lyen_keywords ON key = lyen_words.rowid
  WHERE lyen_words MATCH :query
`;
const best = 'ORDER BY score DESC, id LIMIT :top';

export function keywords(db: DatabaseSync): Keywords {
  db.exec(table);
  const sql = {
    set: db.prepare(`
      INSERT INTO lyen_keywords (id, data) VALUES (?, ?)
      ON CONFLICT (id) DO UPDATE SET data = excluded.data RETURNING key
    `),
    index: db.prepare('INSERT OR REPLACE INTO lyen_words (rowid, words) VALUES (?, ?)'),
    all: db.prepare(`${match} ${best}`),
    some: db.prepare(`${match} AND ${fits} ${best}`),
    unindex: db.prepare(`
      DELETE FROM lyen_words WHERE rowid IN (SELECT key FROM lyen_keywords WHERE ${fits})
    `),
    delete: db.prepare(`DELETE FROM lyen_keywords WHERE ${fits}`),
  };
  const res: Keywords = {
    set: async (items) => {
      transact(db, () => {
        for (const { id, text, data } of items) {
          const row = sql.set.get(id, JSON.stringify(data));
          sql.index.run(row?.key ?? 0, words(text).join(' '));
        }
      });
    },
    find: async ({ text, top, where = {} }) => {
      // A word has only letters and digits, so nothing in it can end the quotes.
      const query = [...new Set(words(text))].map((word) => `"${word}"`).join(' OR ');
      if (query === '') {
        return [];
      }
      const any = Object.keys(where).length === 0;
      const rows = any
        ? sql.all.all({ query, top })
        : sql.some.all({ query, top, where: JSON.stringify(where) });
      return rows.map(({ id, data, score }): Match => ({
        id: String(id),
        score: Number(score),
        data: values(data),
      }));
    },
    delete: async (where) => {
      const fit = { where: JSON.stringify(where) };
      transact(db, () => {
        sql.unindex.run(fit);
        sql.delete.run(fit);
      });
    },
  };
  return res;
}

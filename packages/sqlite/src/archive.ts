import type { DatabaseSync } from 'node:sqlite';
import type { Archive, PastSplit } from '@lyen/core';
import { transact } from '#src/data';
import { content, counts, filter, fromstep, listed, torow, torun, tostep, totals } from '#src/past';
import type { Query } from '#src/past';

const tables = `
  CREATE TABLE IF NOT EXISTS lyen_runs (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, status TEXT NOT NULL, began INTEGER NOT NULL,
    time INTEGER NOT NULL, user TEXT, thread TEXT, tags TEXT, info TEXT NOT NULL,
    content TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS lyen_runs_began ON lyen_runs (began, id);
  CREATE INDEX IF NOT EXISTS lyen_runs_name ON lyen_runs (name, began, id);
  CREATE INDEX IF NOT EXISTS lyen_runs_user ON lyen_runs (user, began, id);
  CREATE INDEX IF NOT EXISTS lyen_runs_thread ON lyen_runs (thread, began, id);
  CREATE INDEX IF NOT EXISTS lyen_runs_time ON lyen_runs (time);
  CREATE TABLE IF NOT EXISTS lyen_steps (
    run TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL,
    status TEXT NOT NULL, began INTEGER NOT NULL, time INTEGER NOT NULL, input INTEGER,
    output INTEGER, cost REAL, info TEXT NOT NULL, PRIMARY KEY (run, id)
  );
`;

const saving = {
  run: `
    INSERT INTO lyen_runs
    SELECT value->>'id', value->>'name', value->>'status', value->>'began', value->>'time',
      value->>'user', value->>'thread', value->>'tags', value->>'info', value->>'content'
    FROM json_each(?) WHERE true
    ON CONFLICT (id) DO UPDATE SET
      name = excluded.name, status = excluded.status, began = min(began, excluded.began),
      time = excluded.time, user = excluded.user, thread = excluded.thread,
      tags = coalesce(excluded.tags, tags), info = excluded.info, content = excluded.content
    WHERE excluded.time >= lyen_runs.time
  `,
  step: `
    INSERT OR IGNORE INTO lyen_steps
    SELECT value->>'run', value->>'id', value->>'name', value->>'kind', value->>'status',
      value->>'began', value->>'time', value->>'input', value->>'output', value->>'cost',
      value->>'info'
    FROM json_each(?)
  `,
} as const;

const sums = 'sum(input) AS input, sum(output) AS output, sum(cost) AS cost';

// Newest first. Only the runs of the page are added up.
function paged(where: string): string {
  return `
    WITH page AS (
      SELECT id, began, tags, info FROM lyen_runs WHERE ${where}
      ORDER BY began DESC, id DESC LIMIT :first
    ), used AS (
      SELECT run, ${sums} FROM lyen_steps WHERE run IN (SELECT id FROM page) GROUP BY run
    )
    SELECT * FROM page LEFT JOIN used ON run = id ORDER BY began DESC, id DESC
  `;
}

// What is counted: runs, or the calls of one kind in them.
function items(by: PastSplit['by'], where: string): string {
  const runs = `SELECT id FROM lyen_runs WHERE ${where}`;
  if (by === 'agent' || by === 'tool' || by === 'model') {
    return `
      SELECT name AS key, status, began, time, input, output, cost FROM lyen_steps
      WHERE kind = '${by}' AND run IN (${runs})
    `;
  }
  return `
    SELECT ${by ?? 'NULL'} AS key, status, began, time, input, output, cost FROM lyen_runs
    LEFT JOIN (SELECT run, ${sums} FROM lyen_steps WHERE run IN (${runs}) GROUP BY run) ON run = id
    WHERE ${where}
  `;
}

// A number from JavaScript has a fraction, which would make it a division with one.
function summed(from: string): string {
  return `
    WITH items AS (
      SELECT *, began / CAST(:every AS INTEGER) * CAST(:every AS INTEGER) AS slot,
        CASE status WHEN 'done' THEN time - began END AS took
      FROM (${from})
    ), ranks AS (
      SELECT *, count(took) OVER (PARTITION BY slot, key) AS ended,
        row_number() OVER (PARTITION BY slot, key ORDER BY took IS NULL, took) AS rank
      FROM items
    )
    SELECT key, slot, count(*) AS count, sum(status = 'failed') AS failed, avg(took) AS mean,
      max(CASE rank WHEN (ended * 95 + 99) / 100 THEN took END) AS high, ${sums}
    FROM ranks GROUP BY slot, key ORDER BY slot, count DESC, coalesce(key, '') LIMIT :first
  `;
}

export function archive(db: DatabaseSync): Archive {
  db.exec(tables);
  const sql = {
    run: db.prepare(saving.run),
    step: db.prepare(saving.step),
    get: db.prepare('SELECT * FROM lyen_runs WHERE id = ?'),
    steps: db.prepare('SELECT info FROM lyen_steps WHERE run = ? ORDER BY began, id'),
  };

  function remove({ sql: where, args }: Query): number {
    const runs = `SELECT id FROM lyen_runs WHERE ${where}`;
    let count = 0;
    transact(db, () => {
      db.prepare(`DELETE FROM lyen_steps WHERE run IN (${runs})`).run(args);
      count = Number(db.prepare(`DELETE FROM lyen_runs WHERE id IN (${runs})`).run(args).changes);
    });
    return count;
  }

  const res: Archive = {
    save: async ({ runs, steps }) => {
      transact(db, () => {
        sql.run.run(JSON.stringify(runs.map((run) => torow(run))));
        sql.step.run(JSON.stringify(steps.map((step) => fromstep(step))));
      });
    },
    list: async ({ first, after, ...where }) => {
      const { sql: own, args } = filter(where);
      const next = after && { id: after.id, began: after.began };
      const text = paged(next ? `${own} AND (began, id) < (:began, :id)` : own);
      const rows = db.prepare(text).all({ ...args, ...next, first });
      return rows.map((row) => listed(row));
    },
    count: async (where) => {
      const { sql: own, args } = filter(where);
      const text = `SELECT status, count(*) AS count FROM lyen_runs WHERE ${own} GROUP BY status`;
      return counts(db.prepare(text).all(args));
    },
    totals: async ({ first, by, every, ...where }) => {
      const { sql: own, args } = filter(where);
      const span = every ?? Number.MAX_SAFE_INTEGER;
      const rows = db.prepare(summed(items(by, own))).all({ ...args, every: span, first });
      return totals(rows, every);
    },
    get: async (id) => {
      const row = sql.get.get(id);
      const steps = sql.steps.all(id).flatMap((step) => tostep(step));
      return row && { run: { ...torun(row), ...content(row) }, steps };
    },
    delete: async (owner) => {
      const own = 'id' in owner ? { sql: 'id = :id', args: { id: owner.id } } : filter(owner);
      remove(own);
    },
    prune: async ({ before, first }) =>
      remove({
        sql: 'id IN (SELECT id FROM lyen_runs WHERE time < :before ORDER BY time, id LIMIT :first)',
        args: { before, first },
      }),
    check: async () => {
      db.prepare('SELECT 1 FROM lyen_runs LIMIT 1').get();
    },
  };
  return res;
}

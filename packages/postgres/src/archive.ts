import type { Archive, PastSplit } from '@lyen/core';
import {
  content,
  counts,
  filter,
  fromstep,
  listed,
  torow,
  torun,
  tostep,
  totals,
  whole,
} from '#src/past';
import type { Query } from '#src/past';
import type { Pool } from '#src/pool';

// "C" sorts ids by character, whatever the language of the database is.
export const archiveTables = `
  CREATE TABLE IF NOT EXISTS lyen_runs (
    id text COLLATE "C" PRIMARY KEY, name text NOT NULL, status text NOT NULL, began bigint NOT NULL,
    time bigint NOT NULL, "user" text, thread text, tags jsonb, info text NOT NULL,
    content text NOT NULL
  );
  CREATE INDEX IF NOT EXISTS lyen_runs_began ON lyen_runs (began, id);
  CREATE INDEX IF NOT EXISTS lyen_runs_name ON lyen_runs (name, began, id);
  CREATE INDEX IF NOT EXISTS lyen_runs_user ON lyen_runs ("user", began, id);
  CREATE INDEX IF NOT EXISTS lyen_runs_thread ON lyen_runs (thread, began, id);
  CREATE INDEX IF NOT EXISTS lyen_runs_time ON lyen_runs (time);
  CREATE TABLE IF NOT EXISTS lyen_steps (
    run text COLLATE "C" NOT NULL, id text COLLATE "C" NOT NULL, name text NOT NULL,
    kind text NOT NULL, status text NOT NULL, began bigint NOT NULL, time bigint NOT NULL,
    input bigint, output bigint, cost float8, info text NOT NULL, PRIMARY KEY (run, id)
  );
`;

const sql = {
  // One statement, so that all of it is saved or nothing. In the order of the ids, so that two
  // writes cannot block each other.
  save: `
    WITH steps AS (
      INSERT INTO lyen_steps
      SELECT * FROM json_populate_recordset(NULL::lyen_steps, $2::json) ORDER BY run, id
      ON CONFLICT DO NOTHING
    )
    INSERT INTO lyen_runs
    SELECT * FROM json_populate_recordset(NULL::lyen_runs, $1::json) ORDER BY id
    ON CONFLICT (id) DO UPDATE SET
      name = excluded.name, status = excluded.status,
      began = least(lyen_runs.began, excluded.began), time = excluded.time,
      "user" = excluded."user", thread = excluded.thread,
      tags = coalesce(excluded.tags, lyen_runs.tags), info = excluded.info,
      content = excluded.content
    WHERE excluded.time >= lyen_runs.time
  `,
  get: 'SELECT began, tags::text AS tags, info, content FROM lyen_runs WHERE id = $1',
  steps: 'SELECT info FROM lyen_steps WHERE run = $1 ORDER BY began, id',
  prune: 'id IN (SELECT id FROM lyen_runs WHERE time < $1 ORDER BY time, id LIMIT $2)',
} as const;

const sums = `
  sum(input)::float8 AS input, sum(output)::float8 AS output, sum(cost)::float8 AS cost
`;

// Newest first. Only the runs of the page are added up.
function paged(where: string): string {
  return `
    WITH page AS (
      SELECT id, began, tags::text AS tags, info FROM lyen_runs WHERE ${where}
      ORDER BY began DESC, id DESC LIMIT $1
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
  const key = by === undefined ? 'NULL::text' : `"${by}"`;
  return `
    SELECT ${key} AS key, status, began, time, input, output, cost FROM lyen_runs
    LEFT JOIN (SELECT run, ${sums} FROM lyen_steps WHERE run IN (${runs}) GROUP BY run) AS used
    ON run = id
    WHERE ${where}
  `;
}

function summed(from: string): string {
  return `
    WITH items AS (
      SELECT *, began / $1::bigint * $1::bigint AS slot,
        CASE status WHEN 'done' THEN time - began END AS took
      FROM (${from}) AS counted
    ), ranks AS (
      SELECT *, count(took) OVER (PARTITION BY slot, key) AS ended,
        row_number() OVER (PARTITION BY slot, key ORDER BY took NULLS LAST) AS rank
      FROM items
    )
    SELECT key, slot, count(*) AS count, count(*) FILTER (WHERE status = 'failed') AS failed,
      avg(took)::float8 AS mean,
      max(CASE rank WHEN (ended * 95 + 99) / 100 THEN took END) AS high, ${sums}
    FROM ranks GROUP BY slot, key ORDER BY slot, count DESC, coalesce(key, '') COLLATE "C" LIMIT $2
  `;
}

export function archive(pool: Pool): Archive {
  async function remove({ sql: where, args }: Query): Promise<number> {
    const { rows } = await pool.query(
      `WITH gone AS (DELETE FROM lyen_runs WHERE ${where} RETURNING id),
      steps AS (DELETE FROM lyen_steps WHERE run IN (SELECT id FROM gone))
      SELECT count(*) AS count FROM gone`,
      args,
    );
    return Number(rows[0]?.count);
  }

  const res: Archive = {
    save: async ({ runs, steps }) => {
      await pool.query(sql.save, [
        JSON.stringify(runs.map((run) => torow(run))),
        JSON.stringify(steps.map((step) => fromstep(step))),
      ]);
    },
    list: async ({ first, after, ...where }) => {
      const next = after ? [after.began, after.id] : [];
      const { sql: own, args } = filter(where, [first, ...next]);
      const { rows } = await pool.query(
        paged(after ? `${own} AND (began, id) < ($2::bigint, $3)` : own),
        args,
      );
      return rows.map((row) => listed(row));
    },
    count: async (where) => {
      const { sql: own, args } = filter(where, []);
      const text = `SELECT status, count(*) AS count FROM lyen_runs WHERE ${own} GROUP BY status`;
      const { rows } = await pool.query(text, args);
      return counts(rows);
    },
    totals: async ({ first, by, every, ...where }) => {
      const { sql: own, args } = filter(where, [every ?? Number.MAX_SAFE_INTEGER, first]);
      const { rows } = await pool.query(summed(items(by, own)), args);
      return totals(rows, every);
    },
    get: async (id) => {
      const [runs, steps] = await Promise.all([
        pool.query(sql.get, [id]),
        pool.query(sql.steps, [id]),
      ]);
      const [row] = runs.rows;
      return (
        row && {
          run: { ...torun(row), ...content(row) },
          steps: steps.rows.flatMap((step) => tostep(step)),
        }
      );
    },
    delete: async (owner) => {
      await remove('id' in owner ? { sql: 'id = $1', args: [owner.id] } : filter(owner, []));
    },
    prune: async ({ before, first }) => remove({ sql: sql.prune, args: [whole(before), first] }),
    check: async () => {
      await pool.query('SELECT 1 FROM lyen_runs LIMIT 1');
    },
  };
  return res;
}

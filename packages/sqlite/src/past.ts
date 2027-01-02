import type {
  PastContent,
  PastCount,
  PastRun,
  PastStep,
  PastTotals,
  PastUsage,
  PastWhere,
} from '@lyen/core';
import type { SQLInputValue, SQLOutputValue } from 'node:sqlite';
import { read } from '#src/json';

type Row = Readonly<Record<string, SQLOutputValue>>;
/** The values of a row by the names of its columns. Those without a value are left out. */
export type Columns = Readonly<Record<string, string | number | undefined>>;
type Args = Record<string, SQLInputValue>;

/** A condition, and the values that it names. */
export type Query = { readonly sql: string; readonly args: Args };

// Only what was written here is read, so one field tells enough.
function isrun(value: unknown): value is Omit<PastRun, 'began' | 'tags'> {
  return typeof value === 'object' && value !== null && 'kind' in value;
}

function isstep(value: unknown): value is PastStep {
  return typeof value === 'object' && value !== null && 'run' in value;
}

function istags(value: unknown): value is NonNullable<PastRun['tags']> {
  return typeof value === 'object' && value !== null;
}

function iscontent(value: unknown): value is PastContent {
  return typeof value === 'object' && value !== null;
}

// What a run has in the table. `info` has all that is in no other column.
export function torow({
  input,
  question,
  data,
  tags,
  began,
  ...info
}: PastRun & PastContent): Columns {
  const { id, name, status, time, user, thread } = info;
  return {
    id,
    name,
    status,
    began,
    time,
    user,
    thread,
    tags: tags && JSON.stringify(tags),
    info: JSON.stringify(info),
    content: JSON.stringify({
      input,
      question,
      data,
    }),
  };
}

export function fromstep(step: PastStep): Columns {
  const { run, id, name, kind, status, began, time, usage: used } = step;
  return { run, id, name, kind, status, began, time, ...used, info: JSON.stringify(step) };
}

export function torun(row: Row): PastRun {
  const info = read(row.info);
  const tags = read(row.tags);
  if (!isrun(info)) {
    throw new Error('The table lyen_runs has a run that cannot be read');
  }
  return { ...info, began: Number(row.began), ...(istags(tags) && { tags }) };
}

function usage({ input, output, cost }: Row): PastUsage {
  return {
    input: Number(input ?? 0),
    output: Number(output ?? 0),
    ...(typeof cost === 'number' && { cost }),
  };
}

export function listed(row: Row): PastRun & { readonly usage: PastUsage } {
  return { ...torun(row), usage: usage(row) };
}

export function content(row: Row): PastContent {
  const all = read(row.content);
  return iscontent(all) ? all : {};
}

export function tostep(row: Row): readonly PastStep[] {
  const step = read(row.info);
  return isstep(step) ? [step] : [];
}

export function counts(rows: readonly Row[]): PastCount {
  return Object.fromEntries(rows.map(({ status, count }) => [String(status), Number(count)]));
}

export function totals(rows: readonly Row[], every: number | undefined): readonly PastTotals[] {
  return rows.map((row) => {
    const { key, slot, count, failed, mean, high } = row;
    return {
      ...(typeof key === 'string' && { key }),
      ...(every !== undefined && { from: Number(slot) }),
      count: Number(count),
      failed: Number(failed),
      ...(typeof mean === 'number' && { took: { mean, high: Number(high) } }),
      usage: usage(row),
    };
  });
}

// Each value has the name of its condition.
const conditions = {
  name: 'name = :name',
  user: 'user = :user',
  thread: 'thread = :thread',
  since: 'began >= :since',
  until: 'began < :until',
  status: 'status IN (SELECT value FROM json_each(:status))',
  tags: `NOT EXISTS (
    SELECT 1 FROM json_each(:tags) AS want WHERE NOT EXISTS (
      SELECT 1 FROM json_each(lyen_runs.tags) AS has
      WHERE has.key = want.key AND has.atom = want.atom
    )
  )`,
} as const;

export function filter({ status, tags, ...rest }: PastWhere): Query {
  const any = typeof status === 'string' ? [status] : status;
  const values = {
    ...rest,
    status: any && JSON.stringify(any),
    tags: tags && JSON.stringify(tags),
  };
  const args: Args = {};
  const parts = ['true'];
  for (const key of ['name', 'user', 'thread', 'since', 'until', 'status', 'tags'] as const) {
    const value = values[key];
    if (value !== undefined) {
      args[key] = value;
      parts.push(conditions[key]);
    }
  }
  return { sql: parts.join(' AND '), args };
}

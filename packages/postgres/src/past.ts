import type {
  PastContent,
  PastCount,
  PastRun,
  PastStep,
  PastTotals,
  PastUsage,
  PastWhere,
} from '@lyen/core';
import { read } from '#src/json';

type Row = Readonly<Record<string, unknown>>;
/** The values of a row by the names of its columns. Those without a value are left out. */
export type Columns = Readonly<Record<string, unknown>>;

/** A condition, and the values that it names. */
export type Query = { readonly sql: string; readonly args: unknown[] };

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
    tags,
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

// Times are kept as whole numbers, and Postgres takes no others to compare them with.
export function whole(time: number): number {
  return Math.min(Math.max(Math.ceil(time), Number.MIN_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
}

// Each gets the place of its value.
const conditions = {
  name: (at: string) => `name = ${at}`,
  user: (at: string) => `"user" = ${at}`,
  thread: (at: string) => `thread = ${at}`,
  since: (at: string) => `began >= ${at}`,
  until: (at: string) => `began < ${at}`,
  status: (at: string) => `status = ANY(${at}::text[])`,
  tags: (at: string) => `(${at}::jsonb = '{}' OR tags @> ${at}::jsonb)`,
} as const;

// Makes a condition of what to find. `args` are the values that the query has already.
export function filter(
  { status, tags, since, until, ...rest }: PastWhere,
  args: readonly unknown[],
): Query {
  const values = {
    ...rest,
    since: since === undefined ? since : whole(since),
    until: until === undefined ? until : whole(until),
    status: typeof status === 'string' ? [status] : status,
    tags: tags && JSON.stringify(tags),
  };
  const all = [...args];
  const parts = ['true'];
  for (const key of ['name', 'user', 'thread', 'since', 'until', 'status', 'tags'] as const) {
    const value = values[key];
    if (value !== undefined) {
      all.push(value);
      parts.push(conditions[key](`$${all.length}`));
    }
  }
  return { sql: parts.join(' AND '), args: all };
}

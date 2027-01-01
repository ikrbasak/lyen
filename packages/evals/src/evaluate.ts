import { explain, grade } from '#src/grade';
import type { Grade } from '#src/grade';
import type { About, Scorer } from '#src/scorer';

const cfg = { limit: 5, digits: 2 } as const;

// Made for each kind of case by itself, since the compiler does not look into a `NoInfer` of several.
type Answered<TCase, TData> = TCase extends unknown
  ? NoInfer<TCase> & { readonly data: TData }
  : never;

/** What {@link evaluate} takes. */
export type EvaluateOptions<
  TCase extends { readonly input: unknown },
  TData,
  TId extends string,
> = {
  /** What to try. Each case has an `input`, and any other fields that the scorers need. */
  readonly cases: readonly TCase[];
  /** Does the work that is measured. */
  readonly run: (sample: NoInfer<TCase> & { readonly signal: AbortSignal }) => Promise<TData>;
  readonly scorers: readonly Scorer<Answered<TCase, TData>, TId>[];
  /** The lowest average for the report to pass, by the id of a scorer. */
  readonly min?: Readonly<Partial<Record<NoInfer<TId>, number>>>;
  /** How often to run each case, since a model does not always say the same. Once by default. */
  readonly repeat?: number;
  /** How many cases run at once. 5 by default. */
  readonly limit?: number;
  readonly signal?: AbortSignal;
} & About;

/** One run of a case. */
export type Row<TCase, TData, TId extends string> = {
  /** The position of the case. */
  readonly at: number;
  readonly case: TCase;
  /** Missing if the run failed. */
  readonly data?: TData;
  /** Why the run failed. All its scores are 0. */
  readonly error?: string;
  readonly scores: Readonly<Record<TId, Grade>>;
  /** Milliseconds that the run took. */
  readonly time: number;
};

/** The outcome of {@link evaluate}, as plain data that can be saved and compared. */
export type Report<TCase = unknown, TData = unknown, TId extends string = string> = {
  /** The scorers that were used. */
  readonly scorers: readonly About<TId>[];
  readonly rows: readonly Row<TCase, TData, TId>[];
  /** The average of each scorer, by its id. */
  readonly scores: Readonly<Record<TId, number>>;
  /** Whether every run and scorer worked, and every average reached its `min`. */
  readonly passed: boolean;
  /** What went wrong, in words. */
  readonly problems: readonly string[];
} & About;

function about<TId extends string>({ id, name, description }: About<TId>): About<TId> {
  return { id, name, description };
}

function average(list: readonly number[]): number {
  return list.reduce((sum, value) => sum + value, 0) / list.length;
}

// Built from a list of all ids, so every id has a value.
function byid<TId extends string, TValue>(
  ids: readonly TId[],
  value: (id: TId) => TValue,
): Record<TId, TValue>;
function byid(ids: readonly string[], value: (id: string) => unknown): Record<string, unknown> {
  return Object.fromEntries(ids.map((id) => [id, value(id)]));
}

async function pool(
  count: number,
  limit: number,
  work: (at: number) => Promise<void>,
): Promise<void> {
  const todo = Array.from({ length: count }, (_item, at) => at).values();
  async function worker(): Promise<void> {
    for (const at of todo) {
      await work(at);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, count) }, async () => worker()));
}

/**
 * Runs something on a list of cases and scores the results. A run or a scorer
 * that fails counts as 0 and is listed in `problems`, so one failure does not
 * lose the rest. Rejects if there are no cases, two scorers share an id, or the
 * signal aborts.
 *
 * @param opts - The cases, the work and the scorers.
 * @returns Every result with its scores, and the averages.
 *
 * @example
 * ```ts
 * const report = await evaluate({
 *   id: "capitals",
 *   name: "Capitals",
 *   description: "Knows the capitals of Europe",
 *   cases: [{ input: "France", expected: "Paris" }],
 *   run: async ({ input }) => app.run("chat", `The capital of ${input}?`),
 *   scorers: [includes(), judge({ id: "polite", name: "Polite", rule: "The answer is polite", model })],
 *   min: { includes: 0.9 },
 * });
 * console.log(table(report));
 * ```
 */
export function evaluate<
  const TCase extends { readonly input: unknown },
  TData,
  const TId extends string,
>(opts: EvaluateOptions<TCase, TData, TId>): Promise<Report<TCase, TData, TId>>;
// Inside, the type of a case is not known yet, so the compiler cannot work out an `Answered`.
export async function evaluate<
  TCase extends { readonly input: unknown },
  TData,
  TId extends string,
>(
  opts: Omit<EvaluateOptions<TCase, TData, TId>, 'scorers'> & {
    readonly scorers: readonly Scorer<TCase & { readonly data: TData }, TId>[];
  },
): Promise<Report<TCase, TData, TId>> {
  const { id, name, description, cases, run, scorers, repeat = 1, limit = cfg.limit } = opts;
  const { signal = new AbortController().signal } = opts;
  const ids = scorers.map((scorer) => scorer.id);
  if (new Set(ids).size < ids.length) {
    throw new Error('Two scorers have the same id');
  }
  if (cases.length === 0) {
    throw new Error('There are no cases');
  }
  const problems: string[] = [];
  const rows: Row<TCase, TData, TId>[] = [];

  async function score(
    scorer: Scorer<TCase & { readonly data: TData }, TId>,
    sample: TCase & { readonly data: TData; readonly signal: AbortSignal },
    at: number,
  ): Promise<readonly [TId, Grade]> {
    try {
      return [scorer.id, grade(await scorer.score(sample))];
    } catch (error) {
      const reason = `Scorer "${scorer.id}" failed on case ${at}: ${explain(error)}`;
      problems.push(reason);
      return [scorer.id, { score: 0, reason }];
    }
  }

  async function one(turn: number): Promise<void> {
    signal.throwIfAborted();
    const at = turn % cases.length;
    const [item] = cases.slice(at, at + 1);
    if (!item) {
      return;
    }
    const began = performance.now();
    try {
      const data = await run({ ...item, signal });
      const time = performance.now() - began;
      const marks = new Map(
        await Promise.all(
          scorers.map(async (scorer) => score(scorer, { ...item, data, signal }, at)),
        ),
      );
      const scores = byid(ids, (key) => marks.get(key) ?? { score: 0 });
      rows[turn] = { at, case: item, data, scores, time };
    } catch (error) {
      const reason = explain(error);
      problems.push(`Case ${at} failed: ${reason}`);
      const scores = byid(ids, () => ({ score: 0 }));
      rows[turn] = { at, case: item, error: reason, scores, time: performance.now() - began };
    }
  }

  await pool(cases.length * repeat, limit, one);
  signal.throwIfAborted();
  const scores = byid(ids, (key) => average(rows.map((row) => row.scores[key].score)));
  for (const key of ids) {
    const least = opts.min?.[key] ?? 0;
    if (scores[key] < least) {
      problems.push(`"${key}" is ${scores[key].toFixed(cfg.digits)}, below ${least}`);
    }
  }
  const info = { id, name, description, scorers: scorers.map((scorer) => about(scorer)) };
  return { ...info, rows, scores, passed: problems.length === 0, problems };
}

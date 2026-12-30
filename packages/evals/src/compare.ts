import type { Report } from '#src/evaluate';

/** How a score changed. */
export type Change = {
  readonly before: number;
  readonly after: number;
};

/** The difference between two reports. */
export type Comparison = {
  /** The averages of the scorers that both reports have. */
  readonly scores: Readonly<Record<string, Change>>;
  /** The cases that got worse, the worst first. */
  readonly worse: readonly ({ readonly at: number; readonly scorer: string } & Change)[];
};

function mean(report: Report, at: number, id: string): number {
  const list = report.rows.filter((row) => row.at === at).map((row) => row.scores[id]?.score ?? 0);
  return list.reduce((sum, value) => sum + value, 0) / list.length;
}

/**
 * Shows what got better or worse, for example against a saved report of the
 * main branch. Both reports must have the same cases in the same order. Throws
 * if the number of cases differs.
 *
 * @param before - The older report.
 * @param after - The newer report.
 * @returns The averages side by side, and the cases that got worse.
 *
 * @example
 * ```ts
 * const { worse } = compare(JSON.parse(await readFile("main.json", "utf8")), report);
 * ```
 */
export function compare(before: Report, after: Report): Comparison {
  const all = [...new Set(after.rows.map(({ at }) => at))];
  if (new Set(before.rows.map(({ at }) => at)).size !== all.length) {
    throw new Error('The reports have different cases');
  }
  const ids = Object.keys(after.scores).filter((id) => Object.hasOwn(before.scores, id));
  const scores = Object.fromEntries(
    ids.map((id) => [id, { before: before.scores[id] ?? 0, after: after.scores[id] ?? 0 }]),
  );
  const worse = all
    .flatMap((at) =>
      ids.map((scorer) => ({
        at,
        scorer,
        before: mean(before, at, scorer),
        after: mean(after, at, scorer),
      })),
    )
    .filter((item) => item.after < item.before)
    .toSorted((left, right) => left.after - left.before - (right.after - right.before));
  return { scores, worse };
}

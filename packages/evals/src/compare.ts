import type { Report } from '#src/evaluate';

/** How a score changed. */
export type Change = {
  readonly before: number;
  readonly after: number;
};

/** The difference between two reports. */
export type Comparison = {
  /** The averages of the scorers that both reports have, over the cases that both have. */
  readonly scores: Readonly<Record<string, Change>>;
  /** The cases that got worse, the worst first. `at` is the position in the newer report. */
  readonly worse: readonly ({
    readonly at: number;
    /** The id of the case, if it has one. */
    readonly id?: string;
    readonly scorer: string;
  } & Change)[];
};

type Item = {
  readonly at: number;
  readonly id: string | undefined;
  readonly rows: Report['rows'];
};

function idof(value: unknown): string | undefined {
  return typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string'
    ? value.id
    : undefined;
}

// The runs of each case, by the id of the case or else by its position.
function items({ rows }: Report): ReadonlyMap<string | number, Item> {
  const groups = Map.groupBy(rows, (row) => idof(row.case) ?? row.at);
  return new Map(
    [...groups].map(([key, list]) => {
      const id = typeof key === 'string' ? key : undefined;
      return [key, { at: list[0]?.at ?? 0, id, rows: list }];
    }),
  );
}

function mean(rows: Report['rows'], id: string): number {
  return rows.reduce((sum, row) => sum + (row.scores[id]?.score ?? 0), 0) / rows.length;
}

function worsened(
  item: { readonly at: number; readonly id?: string },
  scorer: string,
  change: Change,
): Comparison['worse'][number] {
  return { ...item, scorer, ...change };
}

/**
 * Shows what got better or worse, for example against a saved report of the
 * main branch. Cases with an `id`, such as those of a dataset, are matched by
 * it, and those that only one report has are left out. Cases without one must
 * be the same in the same order. Throws if their number differs, or if the
 * reports share no case.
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
  const old = items(before);
  const all = items(after);
  const bare = [...old.keys(), ...all.keys()].some((key) => typeof key === 'number');
  const pairs = [...all].flatMap(([key, now]) => {
    const past = old.get(key);
    return past ? [{ past, now }] : [];
  });
  if (pairs.length === 0 || (bare && old.size !== all.size)) {
    throw new Error('The reports have different cases');
  }
  const ids = Object.keys(after.scores).filter((id) => Object.hasOwn(before.scores, id));
  const sides = {
    before: pairs.flatMap(({ past }) => past.rows),
    after: pairs.flatMap(({ now }) => now.rows),
  };
  const scores = Object.fromEntries(
    ids.map((id) => [id, { before: mean(sides.before, id), after: mean(sides.after, id) }]),
  );
  const worse = pairs
    .flatMap(({ past, now: { at, id, rows } }) =>
      ids.map((scorer) => {
        const change: Change = { before: mean(past.rows, scorer), after: mean(rows, scorer) };
        return worsened(id === undefined ? { at } : { at, id }, scorer, change);
      }),
    )
    .filter((item) => item.after < item.before)
    .toSorted((left, right) => left.after - left.before - (right.after - right.before));
  return { scores, worse };
}

import type {
  Archive,
  PastContent,
  PastRun,
  PastSplit,
  PastStep,
  PastTotals,
  PastUsage,
  PastWhere,
} from '#src/service/archive';

const cfg = { high: 0.95 } as const;

export type Kept = PastRun & PastContent;

export function newer(old: Kept | undefined, run: Kept): Kept {
  if (!old) {
    return run;
  }
  if (run.time < old.time) {
    return old;
  }
  const tags = run.tags ?? old.tags;
  return { ...run, began: Math.min(old.began, run.began), ...(tags && { tags }) };
}

export function total(steps: readonly { readonly usage?: PastUsage | undefined }[]): PastUsage {
  const all = steps.flatMap(({ usage }) => (usage ? [usage] : []));
  const costs = all.flatMap(({ cost }) => (cost === undefined ? [] : [cost]));
  return {
    input: all.reduce((sum, { input }) => sum + input, 0),
    output: all.reduce((sum, { output }) => sum + output, 0),
    ...(costs.length > 0 && { cost: costs.reduce((sum, cost) => sum + cost, 0) }),
  };
}

function fits(run: Kept, where: PastWhere): boolean {
  const { status, tags = {}, since = -Infinity, until = Infinity } = where;
  const any = typeof status === 'string' ? [status] : status;
  return (
    (any?.includes(run.status) ?? true) &&
    run.began >= since &&
    run.began < until &&
    (['name', 'user', 'thread'] as const).every(
      (key) => where[key] === undefined || where[key] === run[key],
    ) &&
    Object.entries(tags).every(([key, value]) => run.tags?.[key] === value)
  );
}

type Spot = Pick<PastRun, 'id' | 'began'>;

// Newest first.
function order(left: Spot, right: Spot): number {
  return right.began - left.began || Number(left.id < right.id) - Number(left.id > right.id);
}

function listed(
  { input: _input, question: _question, data: _data, ...run }: Kept,
  steps: readonly PastStep[],
): PastRun & { readonly usage: PastUsage } {
  return { ...run, usage: total(steps) };
}

type Item = Pick<PastRun, 'began' | 'time'> & {
  readonly status: string;
  readonly key: string | undefined;
  readonly usage: PastUsage | undefined;
};

type Shelf = {
  readonly runs: readonly Kept[];
  readonly steps: (id: string) => readonly PastStep[];
};

// What is counted: the runs, or one kind of call in them.
function items({ runs, steps }: Shelf, by: PastSplit['by']): readonly Item[] {
  if (by === 'agent' || by === 'tool' || by === 'model') {
    return runs
      .flatMap(({ id }) => steps(id).filter(({ kind }) => kind === by))
      .map(({ name: key, status, began, time, usage }) => ({ key, status, began, time, usage }));
  }
  return runs.map((run) => {
    const { status, began, time } = run;
    return { key: by && run[by], status, began, time, usage: total(steps(run.id)) };
  });
}

function summed(list: readonly Item[], from: number | undefined): PastTotals {
  const ended = list.filter(({ status }) => status === 'done');
  const times = ended
    .map(({ began, time }) => time - began)
    .toSorted((left, right) => left - right);
  const high = times[Math.ceil(times.length * cfg.high) - 1];
  const key = list[0]?.key;
  return {
    ...(key !== undefined && { key }),
    ...(from !== undefined && { from }),
    count: list.length,
    failed: list.filter(({ status }) => status === 'failed').length,
    ...(high !== undefined && {
      took: { mean: times.reduce((sum, time) => sum + time, 0) / times.length, high },
    }),
    usage: total(list),
  };
}

function totals(
  shelf: Shelf,
  by: PastSplit['by'],
  every: number | undefined,
): readonly PastTotals[] {
  const groups = new Map<string, { readonly from: number | undefined; readonly list: Item[] }>();
  for (const item of items(shelf, by)) {
    const from = every === undefined ? undefined : Math.floor(item.began / every) * every;
    const place = JSON.stringify([from, item.key]);
    const group = groups.get(place) ?? { from, list: [] };
    group.list.push(item);
    groups.set(place, group);
  }
  return [...groups.values()]
    .map(({ from, list }) => summed(list, from))
    .toSorted(
      (left, right) =>
        (left.from ?? 0) - (right.from ?? 0) ||
        right.count - left.count ||
        ((left.key ?? '') < (right.key ?? '') ? -1 : 1),
    );
}

/**
 * Creates an archive that lives in memory and is lost when the process ends, for
 * tests and for trying things out.
 *
 * @returns An empty archive.
 *
 * @example
 * ```ts
 * const history = createHistory({ archive: createArchive(), log });
 * ```
 */
export function createArchive(): Archive {
  const runs = new Map<string, Kept>();
  const steps = new Map<string, Map<string, PastStep>>();
  function within(id: string): readonly PastStep[] {
    return [...(steps.get(id)?.values() ?? [])];
  }
  function remove(list: readonly Kept[]): void {
    for (const { id } of list) {
      runs.delete(id);
      steps.delete(id);
    }
  }
  function find(where: PastWhere): readonly Kept[] {
    return [...runs.values()].filter((run) => fits(run, where));
  }
  const archive: Archive = {
    save: async (batch) => {
      for (const run of batch.runs) {
        runs.set(run.id, newer(runs.get(run.id), run));
      }
      for (const step of batch.steps) {
        const own = steps.get(step.run) ?? new Map<string, PastStep>();
        own.set(step.id, step);
        steps.set(step.run, own);
      }
    },
    list: async ({ first, after, ...where }) =>
      find(where)
        .filter((run) => !after || order(after, run) < 0)
        .toSorted(order)
        .slice(0, first)
        .map((run) => listed(run, within(run.id))),
    count: async (where) => {
      const groups = Object.groupBy(find(where), ({ status }) => status);
      return Object.fromEntries(Object.entries(groups).map(([key, list]) => [key, list.length]));
    },
    totals: async ({ first, by, every, ...where }) =>
      totals({ runs: find(where), steps: within }, by, every).slice(0, first),
    get: async (id) => {
      const run = runs.get(id);
      return run && { run, steps: within(id).toSorted((left, right) => order(right, left)) };
    },
    delete: async (owner) => {
      // The names of an owner are also those of a run.
      const all = [...runs.values()].map((run) => ({ run, own: new Map(Object.entries(run)) }));
      const [[key, value] = ['', '']] = Object.entries(owner);
      remove(all.filter(({ own }) => own.get(key) === value).map(({ run }) => run));
    },
    prune: async ({ before, first }) => {
      const old = [...runs.values()].filter(({ time }) => time < before).slice(0, first);
      remove(old);
      return old.length;
    },
  };
  return archive;
}

import { randomUUIDv7 } from 'node:crypto';
import type { Schema, Store } from '@lyen/core';
import type { About } from '#src/scorer';

const cfg = { digits: 9 } as const;

/** What {@link createDataset} takes. */
export type DatasetOptions<TInput, TCase> = {
  /** Where the cases are kept, such as a file with `@lyen/sqlite`. */
  readonly store: Store;
  /** What a case looks like. It needs an `input`, and whatever the scorers need. */
  readonly schema: Schema<TInput, TCase>;
} & About;

/** One state of a dataset. */
export type Version = {
  /** The first is 1. */
  readonly version: number;
  /** When it was made, in milliseconds since 1970. */
  readonly time: number;
  readonly note?: string;
};

/**
 * Cases that are kept in a store. Each change makes a new version, and older
 * ones can still be read. Returned by {@link createDataset}.
 *
 * @example
 * ```ts
 * const version = await capitals.add([{ input: "Spain", expected: "Madrid" }], "Reported by Ada");
 * ```
 */
export type Dataset<TInput, TCase> = {
  /** Adds cases, each with a new id. Returns the new version. */
  readonly add: (cases: readonly TInput[], note?: string) => Promise<number>;
  /** Replaces a case. Returns the new version. Rejects if there is no such case. */
  readonly set: (id: string, value: TInput, note?: string) => Promise<number>;
  /** Removes a case. Returns the new version. Rejects if there is no such case. */
  readonly delete: (id: string, note?: string) => Promise<number>;
  /** Reads the newest cases, or those of an earlier version. Rejects if there is no such version. */
  readonly cases: (opts?: {
    readonly version?: number;
  }) => Promise<readonly (TCase & { readonly id: string })[]>;
  /** Lists the versions, oldest first. */
  readonly versions: () => Promise<readonly Version[]>;
} & About;

type Edit = {
  readonly set: readonly { readonly id: string; readonly value: unknown }[];
  readonly drop?: string;
};

type Saved = Version & Edit;

function issaved(value: unknown): value is Saved {
  return typeof value === 'object' && value !== null && 'version' in value && 'set' in value;
}

// The cases once all edits are done, in the order in which they were added.
function replay(list: readonly Saved[]): ReadonlyMap<string, unknown> {
  const res = new Map<string, unknown>();
  for (const { set, drop } of list) {
    for (const { id, value } of set) {
      res.set(id, value);
    }
    if (drop !== undefined) {
      res.delete(drop);
    }
  }
  return res;
}

function brief({ version, time, note }: Saved): Version {
  return note === undefined ? { version, time } : { version, time, note };
}

/**
 * Keeps the cases of an evaluation in a store, with every version of them. The
 * schema checks each case when it is written and when it is read. Several
 * people can change one dataset at once without losing a change.
 *
 * @param opts - What the cases look like, and where they are kept.
 * @returns The dataset.
 *
 * @example
 * ```ts
 * const capitals = createDataset({
 *   id: "capitals",
 *   name: "Capitals",
 *   description: "The capitals of Europe",
 *   schema: z.object({ input: z.string(), expected: z.string() }),
 *   store,
 * });
 * await capitals.add([{ input: "France", expected: "Paris" }]);
 * const report = await evaluate({ ...rest, cases: await capitals.cases() });
 * ```
 */
export function createDataset<TInput, TCase extends { readonly input: unknown }>(
  opts: DatasetOptions<TInput, TCase>,
): Dataset<TInput, TCase> {
  const { id: self, name, description, store, schema } = opts;
  const prefix = `dataset/${encodeURIComponent(self)}/`;

  async function check(value: unknown): Promise<TCase> {
    const res = await schema['~standard'].validate(value);
    if (res.issues) {
      const why = res.issues.map(({ message }) => message).join(', ');
      throw new Error(`A case of "${self}" is invalid: ${why}`);
    }
    return res.value;
  }

  async function named(id: string, value: unknown): Promise<TCase & { readonly id: string }> {
    const item = await check(value);
    return { ...item, id };
  }

  async function read(first?: number): Promise<readonly Saved[]> {
    const entries = await store.list(prefix, first === undefined ? {} : { first });
    return entries.map(({ value }) => value).filter((value) => issaved(value));
  }

  // One entry holds all of a version, so nobody can read half of it.
  async function change(edit: Edit, note: string | undefined, need?: string): Promise<number> {
    for (;;) {
      const all = await read();
      if (need !== undefined && !replay(all).has(need)) {
        throw new Error(`There is no case "${need}" in "${self}"`);
      }
      const version = all.length + 1;
      const saved = { version, time: Date.now(), ...(note !== undefined && { note }), ...edit };
      // Someone else can have made this version in the meantime.
      if (await store.add(`${prefix}${String(version).padStart(cfg.digits, '0')}`, saved)) {
        return version;
      }
    }
  }

  const res: Dataset<TInput, TCase> = {
    id: self,
    name,
    description,
    add: async (cases, note) => {
      await Promise.all(cases.map(async (value) => check(value)));
      return change({ set: cases.map((value) => ({ id: randomUUIDv7(), value })) }, note);
    },
    set: async (id, value, note) => {
      await check(value);
      return change({ set: [{ id, value }] }, note, id);
    },
    delete: async (id, note) => change({ set: [], drop: id }, note, id),
    cases: async ({ version } = {}) => {
      const list = await read(version);
      if (version !== undefined && list.at(-1)?.version !== version) {
        throw new Error(`There is no version ${version} of "${self}"`);
      }
      return Promise.all([...replay(list)].map(async ([id, value]) => named(id, value)));
    },
    versions: async () => {
      const list = await read();
      return list.map((item) => brief(item));
    },
  };
  return res;
}

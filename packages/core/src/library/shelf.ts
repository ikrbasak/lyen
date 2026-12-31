import type { Logger } from '#src/service/log';
import type { Store } from '#src/service/store';

const cfg = { digits: 9 } as const;

/** What a stored skill says. */
export type SkillText = {
  /** Tells the model when to load the skill. It always sees this, so keep it short. */
  readonly description: string;
  /** What the model reads once it has loaded the skill. */
  readonly instructions: string;
  /** The names of the tools it brings, as they are registered in the library. */
  readonly tools?: readonly string[];
};

/** When a version of a stored skill was made. */
export type SkillInfo = {
  /** The first is 1. */
  readonly version: number;
  /** When it was made, in milliseconds since 1970. */
  readonly time: number;
  readonly note?: string;
};

/** One version of a stored skill. It never changes. */
export type SkillVersion = SkillInfo & SkillText;

/** Which versions of a skill are in use. */
export type Active = {
  /** The version that runs get, or nothing if the skill is not in use. */
  readonly active?: number;
  /** A version that a share of the runs gets instead. `share` is from 0 to 1. */
  readonly trial?: { readonly version: number; readonly share: number };
};

function isrecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

function isversion(value: unknown): value is SkillVersion {
  return (
    isrecord(value) &&
    typeof value.version === 'number' &&
    typeof value.description === 'string' &&
    typeof value.instructions === 'string' &&
    (value.tools === undefined ||
      (Array.isArray(value.tools) && value.tools.every((name) => typeof name === 'string')))
  );
}

function isactive(value: unknown): value is Active {
  if (!isrecord(value)) {
    return false;
  }
  const { active, trial } = value;
  const tried =
    trial === undefined ||
    (isrecord(trial) && typeof trial.version === 'number' && typeof trial.share === 'number');
  return tried && (active === undefined || typeof active === 'number');
}

/** The entries of one library in a store. */
export type Shelf = {
  /** Reads one version, or `undefined` if it is missing or is not a skill. */
  readonly get: (name: string, version: number) => Promise<SkillVersion | undefined>;
  readonly versions: (name: string) => Promise<readonly SkillVersion[]>;
  /** Reads the newest version. */
  readonly last: (name: string) => Promise<SkillVersion | undefined>;
  /** Adds a version with the next number. */
  readonly put: (name: string, text: SkillText, note: string | undefined) => Promise<number>;
  /** Reads what is in use, for one skill or for all. */
  readonly active: (name: string) => Promise<Active | undefined>;
  readonly all: () => Promise<readonly (Active & { readonly name: string })[]>;
  readonly use: (name: string, active: Active) => Promise<void>;
};

/**
 * Keeps the skills of a library in a store. Each version is one entry, and so
 * is what is in use of each skill, so nobody can read half of a change.
 *
 * @param store - The store.
 * @param id - The library.
 * @param log - Hears of entries that are not what they should be.
 * @returns Reads and writes the entries.
 */
export function shelf(store: Store, id: string, log: Logger): Shelf {
  const root = `library/${encodeURIComponent(id)}/`;
  // Versions never change, so each is read only once.
  const known = new Map<string, SkillVersion>();

  function prefix(name: string): string {
    return `${root}version/${encodeURIComponent(name)}/`;
  }

  function key(name: string, version: number): string {
    return `${prefix(name)}${String(version).padStart(cfg.digits, '0')}`;
  }

  async function last(name: string): Promise<SkillVersion | undefined> {
    const [entry] = await store.list(prefix(name), { last: 1 });
    return isversion(entry?.value) ? entry.value : undefined;
  }

  const res: Shelf = {
    get: async (name, version) => {
      const place = key(name, version);
      const text = known.get(place) ?? (await store.get(place));
      if (isversion(text)) {
        known.set(place, text);
      }
      return isversion(text) ? text : undefined;
    },
    versions: async (name) => {
      const entries = await store.list(prefix(name));
      return entries.map(({ value }) => value).filter((value) => isversion(value));
    },
    last,
    put: async (name, text, note) => {
      const newest = await last(name);
      let version = (newest?.version ?? 0) + 1;
      const time = Date.now();
      // Someone else can have made this version in the meantime.
      while (
        !(await store.add(key(name, version), {
          version,
          time,
          ...(note !== undefined && { note }),
          ...text,
        }))
      ) {
        version += 1;
      }
      // Lists the skill, unless it is listed already.
      await store.add(`${root}active/${encodeURIComponent(name)}`, {});
      return version;
    },
    active: async (name) => {
      const value = await store.get(`${root}active/${encodeURIComponent(name)}`);
      return isactive(value) ? value : undefined;
    },
    all: async () => {
      const from = `${root}active/`;
      const entries = await store.list(from);
      return entries.flatMap(({ key: at, value }) => {
        if (isactive(value)) {
          return [{ name: decodeURIComponent(at.slice(from.length)), ...value }];
        }
        log.warn({ key: at }, 'A stored skill cannot be read');
        return [];
      });
    },
    use: async (name, active) => store.set(`${root}active/${encodeURIComponent(name)}`, active),
  };
  return res;
}

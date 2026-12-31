/** Who wrote something. */
export type Author = {
  /** The key of the agent, or the keys down to it, such as `team.writer`. */
  readonly agent?: string;
  /** The id of the run. */
  readonly run?: string;
  readonly user?: string;
};

/** Something that was learned. */
export type Entry = {
  /** Stays the same when the entry changes. */
  readonly id: string;
  /** The first is 1. Pass the one you read when you change the entry. */
  readonly version: number;
  readonly title: string;
  readonly text: string;
  /** Who wrote this version. */
  readonly by: Author;
  /** When this version was written, in milliseconds since 1970. */
  readonly time: number;
  /** When the entry was added. */
  readonly begun: number;
  /** Where it belongs, such as a team. Nothing outside can read it. */
  readonly scope: Readonly<Record<string, string>>;
};

/** One state of an entry, as listed by `versions`. */
export type EntryVersion = Pick<Entry, 'version' | 'title' | 'by' | 'time'> & {
  readonly deleted?: true;
};

/**
 * Thrown when an entry is not at the version that a change was made for,
 * because someone else changed it. Nothing was written: read the entry again
 * and decide what still applies.
 *
 * @example
 * ```ts
 * if (error instanceof ConflictError) console.log(`${error.id} is at ${error.version}`);
 * ```
 */
export class ConflictError extends Error {
  override readonly name = 'ConflictError';
  /** The id of the entry. */
  readonly id: string;
  /** The version it has now. */
  readonly version: number;

  constructor(id: string, version: number) {
    super(`Entry ${id} is at version ${version} now. Read it again before you change it.`);
    this.id = id;
    this.version = version;
  }
}

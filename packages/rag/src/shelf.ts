import type { Logger, Store } from '@lyen/core';
import type { Author, Entry, EntryVersion } from '#src/entry';
import { reader } from '#src/read';
import type { Records } from '#src/record';
import { records } from '#src/record';
import type { FindOptions, Search } from '#src/search';
import { writer } from '#src/write';

/** Settings for one write. */
export type WriteOptions = {
  /** Adds to who is known from `within`. */
  readonly by?: Author;
  readonly signal?: AbortSignal;
};

/** What a write returns. */
export type Written = Entry & {
  /**
   * Whether `find` knows this version. If not, the entry is saved and can be read and listed, but
   * the search failed. The next change of the entry tries again, and so does `rebuild`.
   */
  readonly indexed: boolean;
};

/** An entry that fits a question. */
export type Found = Entry & {
  /** The part of the entry that fits best. */
  readonly piece: string;
  /** How well it fits, as in a `Hit` of the search. */
  readonly score: number;
};

/**
 * What is known in one scope. Get one with `within`. Nothing it does can reach
 * another scope.
 *
 * @example
 * ```ts
 * const team = base.within({ team: "support" }, { user: "ada" });
 * const entry = await team.add({ title: "Refunds", text: "They take 5 days." });
 * await team.change(entry.id, { version: entry.version, text: "They take 3 days." });
 * ```
 */
export type Knowledge = {
  /**
   * Adds an entry. With an `id` of your own, adding the same title and text again changes nothing
   * and returns the entry as it is now. Rejects with a `ConflictError` if the id is taken by
   * something else.
   */
  readonly add: (
    entry: { readonly id?: string; readonly title: string; readonly text: string },
    opts?: WriteOptions,
  ) => Promise<Written>;
  /**
   * Makes a new version of an entry. `version` is the one you read. Rejects with a
   * `ConflictError` if someone else changed it since, and with a `NotFoundError` if it is gone.
   */
  readonly change: (
    id: string,
    change: { readonly version: number; readonly title?: string; readonly text?: string },
    opts?: WriteOptions,
  ) => Promise<Written>;
  /** Makes an earlier version the newest again, also of a deleted entry. Rejects like `change`. */
  readonly restore: (
    id: string,
    change: { readonly version: number; readonly to: number },
    opts?: WriteOptions,
  ) => Promise<Written>;
  /**
   * Hides an entry. Its versions stay, so `restore` can bring it back. Returns the version that
   * this made. Rejects like `change`.
   */
  readonly delete: (
    id: string,
    change: { readonly version: number },
    opts?: WriteOptions,
  ) => Promise<number>;
  /** Removes an entry with all its versions, for good. If it rejects, call it again. */
  readonly forget: (id: string) => Promise<void>;
  /** Reads an entry, or an earlier version of it. */
  readonly get: (id: string, opts?: { readonly version?: number }) => Promise<Entry | undefined>;
  /** Lists the entries, the last added first. 50 by default. For the next ones, pass the last as `after`. */
  readonly list: (opts?: {
    readonly first?: number;
    readonly after?: Pick<Entry, 'id' | 'begun'> | undefined;
  }) => Promise<readonly Entry[]>;
  /** Lists the versions of an entry, oldest first, also those of a deleted one. */
  readonly versions: (id: string) => Promise<readonly EntryVersion[]>;
  /** Finds entries that fit a question, the best first. */
  readonly find: (query: string, opts?: Omit<FindOptions, 'where'>) => Promise<readonly Found[]>;
};

/** What all scopes of a knowledge base share. */
export type Common = {
  readonly base: string;
  readonly store: Store;
  readonly search: Search;
  readonly size: number;
  readonly log: Logger | undefined;
};

/** One opened scope. */
export type Place = {
  readonly book: Records;
  readonly scope: Entry['scope'];
  readonly by: Author;
} & Common;

export function shelve(common: Common, scope: Entry['scope'], by: Author): Knowledge {
  const place = { ...common, scope, by, book: records(common.store, common.base, scope) };
  return { ...reader(place), ...writer(place) };
}

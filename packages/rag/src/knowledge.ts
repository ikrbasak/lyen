import type { Aged, Logger, Store } from '@lyen/core';
import type { Author } from '#src/entry';
import { follow } from '#src/follow';
import { settle } from '#src/merge';
import { prune } from '#src/prune';
import { islisted, records, rootof } from '#src/record';
import type { Search } from '#src/search';
import { shelve } from '#src/shelf';
import type { Knowledge } from '#src/shelf';

const cfg = { size: 20_000, page: 20 } as const;

/** What {@link createKnowledge} takes. */
export type KnowledgeOptions<TName extends string> = {
  /** Names it in the store. Another id is another knowledge base. */
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** Keeps the entries and all their versions. Usually the store of the app. */
  readonly store: Store;
  /** Finds the entries. Its own data must be used for nothing else. */
  readonly search: Search;
  /** What separates entries, such as `["team", "customer"]`. `[]` if everyone shares all of them. */
  readonly scope: readonly TName[];
  /** The most characters in the text of an entry. 20,000 by default. */
  readonly size?: number;
  /** Hears about entries that could not be indexed. Without it, only `indexed` tells. */
  readonly log?: Logger;
};

/** Entries that agents and people write, in scopes. Returned by {@link createKnowledge}. */
export type KnowledgeBase<TName extends string> = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /**
   * Opens one scope. It must name every part of the scope, so none can be forgotten, and only
   * entries with exactly these values are in it. `by` is noted with each change. Throws if a value
   * is missing or empty.
   *
   * @example
   * ```ts
   * const team = base.within({ team: session.team }, { user: session.user });
   * ```
   */
  readonly within: (scope: Readonly<Record<TName, string>>, by?: Author) => Knowledge;
  /**
   * Indexes every entry of every scope again, for example after a failure or with an empty index
   * for another embedder. Can run while entries change. Returns how many places it looked at. If
   * it rejects, call it again.
   */
  readonly rebuild: (opts?: { readonly signal?: AbortSignal }) => Promise<number>;
  /**
   * Removes history of every scope for good: versions that were replaced more than `age`
   * milliseconds ago, and entries that were deleted so long ago. The newest version of an entry
   * always stays, however old it is. Returns how many versions it removed. If it rejects, call it
   * again.
   *
   * @example
   * ```ts
   * await base.prune({ age: 90 * 86_400_000 });
   * ```
   */
  readonly prune: (opts: Aged) => Promise<number>;
};

/**
 * Creates a place where agents save what they learned, and where other agents
 * and later runs find it. The store is the truth: an entry is written there
 * first, and then indexed. Every change makes a new version, and a change of an
 * entry that someone else changed first rejects.
 *
 * What an agent writes here, other agents read. Do not trust it more than any
 * other text from outside.
 *
 * @param opts - Where to keep and find the entries, and what separates them.
 * @returns The knowledge base. Pass it to an app as a dependency.
 *
 * @example
 * ```ts
 * const base = createKnowledge({
 *   id: "lessons",
 *   name: "Lessons",
 *   description: "What the support agents learned",
 *   store,
 *   search: createSearch({ keywords }),
 *   scope: ["team"],
 * });
 * const team = base.within({ team: "support" });
 * await team.add({ title: "Refunds", text: "They take 5 days." });
 * const [best] = await team.find("How long does a refund take?");
 * ```
 */
export function createKnowledge<TName extends string>(
  opts: KnowledgeOptions<TName>,
): KnowledgeBase<TName> {
  const { id: base, name, description, store, search, scope: names, size = cfg.size, log } = opts;
  const common = { base, store, search, size, log };

  const res: KnowledgeBase<TName> = {
    id: base,
    name,
    description,
    within: (scope, by = {}) => {
      const values = Object.entries<unknown>(scope);
      const known = new Set<string>(names);
      // A missing value must not open a scope that all others with a missing value share.
      const good = values.every(
        ([key, value]) => known.has(key) && typeof value === 'string' && value !== '',
      );
      if (!good || values.length !== known.size) {
        throw new Error(`The scope of "${base}" needs a text for each of: ${names.join(', ')}`);
      }
      return shelve(common, { ...scope }, by);
    },
    prune: async (old) => prune(common, old),
    rebuild: async ({ signal } = {}) => {
      let count = 0;
      let after = '';
      for (let more = true; more;) {
        signal?.throwIfAborted();
        const places = await store.list(`${rootof(base)}/list/`, { first: cfg.page, after });
        const items = places.flatMap(({ value }) => (islisted(value) ? [value] : []));
        await settle(
          items.map(async ({ id, scope }) =>
            follow(search, records(store, base, scope), { id, signal }),
          ),
        );
        count += items.length;
        after = places.at(-1)?.key ?? after;
        more = places.length === cfg.page;
      }
      return count;
    },
  };
  return res;
}

/** One stored value with its key. */
export interface Entry {
  readonly key: string;
  readonly value: unknown;
}

/**
 * Where an app keeps paused runs and conversations. Values are plain data, and
 * keys sort as text. A failing store makes the run that uses it reject.
 *
 * @example
 * ```ts
 * const app = start({ tools: { user }, deps: { db }, store: createStore(), log });
 * ```
 */
export interface Store {
  /** Reads a value, or `undefined` if the key is not there. */
  get(key: string): Promise<unknown>;
  /** Writes a value, replacing the one under the same key. */
  set(key: string, value: unknown): Promise<void>;
  /** Removes a value. Does nothing if the key is not there. */
  delete(key: string): Promise<void>;
  /** Reads the entries whose key starts with `prefix`, sorted by key. `after` leaves out that key and all before it, and `last` keeps only the final ones. */
  list(prefix: string, opts?: { last?: number; after?: string }): Promise<readonly Entry[]>;
}

/**
 * Creates a store that lives in memory and is lost when the process ends. It
 * copies values, so a value that cannot be copied, such as a function, throws.
 *
 * @returns An empty store.
 *
 * @example
 * ```ts
 * const store = createStore();
 * await store.set("greeting", "hello");
 * ```
 */
export function createStore(): Store {
  const items = new Map<string, unknown>();
  const store: Store = {
    get: async (key) => structuredClone(items.get(key)),
    set: async (key, value) => {
      items.set(key, structuredClone(value));
    },
    delete: async (key) => {
      items.delete(key);
    },
    list: async (prefix, opts) => {
      const after = opts?.after ?? '';
      const keys = [...items.keys()]
        .filter((key) => key.startsWith(prefix) && key > after)
        .toSorted();
      const kept =
        opts?.last === undefined ? keys : keys.slice(Math.max(0, keys.length - opts.last));
      return kept.map((key) => ({ key, value: structuredClone(items.get(key)) }));
    },
  };
  return store;
}

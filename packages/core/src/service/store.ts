/** One stored value with its key. */
export type Entry = {
  readonly key: string;
  readonly value: unknown;
};

/** Which entries {@link Store} lists. */
export type ListOptions = {
  readonly after?: string;
  readonly first?: number;
  readonly last?: number;
};

/**
 * Where an app keeps paused runs and conversations. Values are plain data, and
 * keys sort as text. A failing store makes the run that uses it reject.
 *
 * @example
 * ```ts
 * const app = start({ tools: { user }, deps: { db }, store: createStore(), log });
 * ```
 */
export type Store = {
  /** Reads a value, or `undefined` if the key is not there. */
  get(key: string): Promise<unknown>;
  /** Writes a value, replacing the one under the same key. */
  set(key: string, value: unknown): Promise<void>;
  /** Writes a value only if the key is not there yet, in one atomic step. Returns whether it did. */
  add(key: string, value: unknown): Promise<boolean>;
  /** Removes a value. Does nothing if the key is not there. */
  delete(key: string): Promise<void>;
  /** Removes all values whose key starts with `prefix`. */
  clear(prefix: string): Promise<void>;
  /** Reads the entries whose key starts with `prefix`, sorted by key. `after` leaves out that key and all before it, and `first` or `last` keeps only that many from that end. */
  list(prefix: string, opts?: ListOptions): Promise<readonly Entry[]>;
};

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
    add: async (key, value) => {
      const free = !items.has(key);
      if (free) {
        items.set(key, structuredClone(value));
      }
      return free;
    },
    delete: async (key) => {
      items.delete(key);
    },
    clear: async (prefix) => {
      for (const key of items.keys()) {
        if (key.startsWith(prefix)) {
          items.delete(key);
        }
      }
    },
    list: async (prefix, opts) => {
      const after = opts?.after ?? '';
      const keys = [...items.keys()]
        .filter((key) => key.startsWith(prefix) && key > after)
        .toSorted();
      const { first = keys.length, last = keys.length } = opts ?? {};
      const kept = keys.slice(Math.max(0, keys.length - last)).slice(0, first);
      return kept.map((key) => ({ key, value: structuredClone(items.get(key)) }));
    },
  };
  return store;
}

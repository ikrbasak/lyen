/**
 * Where an app keeps results for a while. Values are plain data. A cache may
 * forget a value at any time, and a failing one is logged and skipped.
 *
 * @example
 * ```ts
 * const app = start({ tools: { rate }, deps: { bank }, cache: createCache(), log });
 * ```
 */
export type Cache = {
  /** Reads a value, or `undefined` if it is not there or too old. */
  get(key: string): Promise<unknown>;
  /** Keeps a value for `ttl` milliseconds. */
  set(key: string, value: unknown, ttl: number): Promise<void>;
  /** Removes a value. Does nothing if the key is not there. */
  delete(key: string): Promise<void>;
  /**
   * Removes at most `first` values whose time is over, and returns how many. A cache that does this
   * by itself, like Redis, has no such method.
   */
  clean?(first: number): Promise<number>;
};

const cfg = { max: 1000 } as const;

/** The settings of {@link createCache}. */
export type CacheOptions = {
  /** How many values to keep. The one unused for longest goes first. 1000 by default. */
  readonly max?: number;
};

/**
 * Creates a cache that lives in memory. It copies values, so a value that
 * cannot be copied, such as a function, throws.
 *
 * @param opts - How much to keep.
 * @returns An empty cache.
 *
 * @example
 * ```ts
 * const cache = createCache({ max: 500 });
 * await cache.set("rate", 1.08, 60_000);
 * ```
 */
export function createCache(opts: CacheOptions = {}): Cache {
  const { max = cfg.max } = opts;
  // A map keeps the order of insertion, so the first key is the one unused for longest.
  const items = new Map<string, { value: unknown; until: number }>();
  function touch(key: string): { value: unknown } | undefined {
    const item = items.get(key);
    items.delete(key);
    if (!item || item.until <= Date.now()) {
      return undefined;
    }
    items.set(key, item);
    return item;
  }
  const cache: Cache = {
    get: async (key) => structuredClone(touch(key)?.value),
    set: async (key, value, ttl) => {
      const item = { value: structuredClone(value), until: Date.now() + ttl };
      items.delete(key);
      items.set(key, item);
      const [first] = items.keys();
      if (items.size > max && first !== undefined) {
        items.delete(first);
      }
    },
    delete: async (key) => {
      items.delete(key);
    },
    clean: async (first) => {
      const now = Date.now();
      const over = [...items].filter(([, { until }]) => until <= now).slice(0, first);
      for (const [key] of over) {
        items.delete(key);
      }
      return over.length;
    },
  };
  return cache;
}

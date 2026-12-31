/** A stored vector with what it stands for. */
export type Vector = {
  readonly id: string;
  readonly vector: readonly number[];
  /** Plain values to filter by, and to get back with a match. */
  readonly data: Readonly<Record<string, string | number | boolean>>;
};

/** What was found, by meaning or by words. */
export type Match = {
  /**
   * Higher is better. From {@link Vectors}, 1 is the same direction, and 0 has
   * nothing in common. From `Keywords` it is above 0 and only sorts the matches
   * of one query.
   */
  readonly score: number;
} & Omit<Vector, 'vector'>;

/** What to look for in {@link Vectors}. */
export type VectorQuery = {
  readonly vector: readonly number[];
  /** The most matches to return. */
  readonly top: number;
  /** Only vectors whose data has all of these values. */
  readonly where?: Vector['data'];
};

/**
 * Finds things by meaning. An adapter package provides one for a real database.
 * All vectors in it must have the same length.
 *
 * @example
 * ```ts
 * const memory = createMemory({ store, recall: { embedder, vectors: createVectors() } });
 * ```
 */
export type Vectors = {
  /** Adds vectors, replacing those with the same id. */
  set(items: readonly Vector[]): Promise<void>;
  /** Returns the closest vectors, the closest first. */
  find(query: VectorQuery): Promise<readonly Match[]>;
  /** Removes every vector whose data has all of these values. */
  delete(where: Vector['data']): Promise<void>;
  /** Rejects if they cannot be reached. */
  check?(): Promise<void>;
};

/** Turns texts into vectors. An adapter package provides one for a real model. */
export type Embedder = {
  readonly id: string;
  /** Returns one vector per text, in the same order. */
  embed(texts: readonly string[], signal: AbortSignal): Promise<readonly (readonly number[])[]>;
};

// Whether the data has all of these values.
export function fits(data: Vector['data'], where: Vector['data']): boolean {
  return Object.entries(where).every(([key, value]) => data[key] === value);
}

// Of length one, so that a query only multiplies.
function unit(vector: readonly number[]): Float64Array {
  const size = Math.hypot(...vector);
  return Float64Array.from(vector, (value) => (size === 0 ? 0 : value / size));
}

function dot(left: Float64Array, right: Float64Array): number {
  if (left.length !== right.length) {
    throw new Error(`Vectors of length ${left.length} and ${right.length} cannot be compared`);
  }
  let sum = 0;
  for (const [at, value] of left.entries()) {
    sum += value * (right[at] ?? 0);
  }
  return sum;
}

/**
 * Creates vectors that live in memory and are lost when the process ends. It
 * compares every vector, which is fine for some ten thousand.
 *
 * @returns An empty set of vectors.
 *
 * @example
 * ```ts
 * const vectors = createVectors();
 * ```
 */
export function createVectors(): Vectors {
  const items = new Map<string, { data: Vector['data']; vector: Float64Array }>();
  const vectors: Vectors = {
    set: async (list) => {
      for (const { id, vector, data } of list) {
        items.set(id, { data: { ...data }, vector: unit(vector) });
      }
    },
    find: async ({ vector, top, where = {} }) => {
      const wanted = unit(vector);
      return [...items]
        .filter(([, item]) => fits(item.data, where))
        .map(([id, item]) => ({ id, data: item.data, score: dot(item.vector, wanted) }))
        .toSorted((left, right) => right.score - left.score)
        .slice(0, top);
    },
    delete: async (where) => {
      for (const [id, { data }] of items) {
        if (fits(data, where)) {
          items.delete(id);
        }
      }
    },
  };
  return vectors;
}

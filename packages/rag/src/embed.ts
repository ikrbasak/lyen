import type { Cache, Embedder, Logger } from '@lyen/core';

const cfg = { max: 2, delay: 500 } as const;

/** How {@link embed} works. `createSearch` takes the same settings, without `signal`. */
export type EmbedOptions = {
  /**
   * Asks again after an error, up to `max` more times, waiting `delay` milliseconds before each.
   * 2 times and 500 milliseconds by default. An error whose `isRetryable` is false is not retried.
   */
  readonly retry?: { readonly max: number; readonly delay?: number };
  /** Keeps vectors, so that the same text is not paid for twice. Off by default. */
  readonly cached?: {
    readonly cache: Cache;
    /** How many milliseconds a vector is kept. */
    readonly ttl: number;
    /** Separates vectors. Set it if two embedders have the same `id` but other settings. */
    readonly key?: string;
  };
  readonly signal?: AbortSignal;
  /** Hears about retries and about a cache that fails. Without it, nobody does. */
  readonly log?: Logger;
};

type Values = readonly (readonly number[])[];

// Providers mark errors that would only happen again, for example a wrong key.
function hopeless(error: unknown): boolean {
  return error instanceof Error && 'isRetryable' in error && error.isRetryable === false;
}

async function wait(delay: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  const { promise, resolve, reject } = Promise.withResolvers<boolean>();
  function stop(): void {
    reject(signal.reason);
  }
  const timer = setTimeout(resolve, delay, true);
  signal.addEventListener('abort', stop, { once: true });
  try {
    await promise;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}

async function ask(
  embedder: Embedder,
  texts: readonly string[],
  { retry = cfg, signal = new AbortController().signal, log }: EmbedOptions,
): Promise<Values> {
  const { max, delay = 0 } = retry;
  for (let tries = 0; ; tries += 1) {
    signal.throwIfAborted();
    try {
      return await embedder.embed(texts, signal);
    } catch (error) {
      if (tries >= max || signal.aborted || hopeless(error)) {
        throw error;
      }
      log?.warn({ embedder: embedder.id, err: error }, 'Embedding failed, retrying');
      await wait(delay, signal);
    }
  }
}

// Another version of Lyen, or another program, may have written the value.
function isvector(value: unknown): value is readonly number[] {
  return Array.isArray(value) && value.length > 0 && value.every((item) => Number.isFinite(item));
}

async function keyof(id: string, group: string | undefined, text: string): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([id, group ?? '', text]));
  return `embed/${new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).toHex()}`;
}

// A cache only saves time and money, so a failing one must not fail the call.
async function soft<TData>(
  work: readonly Promise<TData>[],
  log: Logger | undefined,
): Promise<readonly (TData | undefined)[]> {
  const done = await Promise.allSettled(work);
  const failed = done.find((item) => item.status === 'rejected');
  if (failed) {
    const err: unknown = failed.reason;
    log?.warn({ err }, 'Cache failed');
  }
  return done.map((item) => (item.status === 'fulfilled' ? item.value : undefined));
}

// The vectors of texts that are different from each other.
async function request(
  embedder: Embedder,
  texts: readonly string[],
  opts: EmbedOptions,
): Promise<Values> {
  const list = texts.length > 0 ? await ask(embedder, texts, opts) : [];
  if (list.length !== texts.length) {
    throw new Error(`${embedder.id} returned ${list.length} vectors for ${texts.length} texts`);
  }
  return list;
}

// Asks the embedder only for what the cache does not have.
async function lookup(
  embedder: Embedder,
  texts: readonly string[],
  opts: EmbedOptions,
): Promise<Values> {
  const { cached, log } = opts;
  if (!cached) {
    return request(embedder, texts, opts);
  }
  const { cache, ttl, key: group } = cached;
  const keys = await Promise.all(texts.map(async (text) => keyof(embedder.id, group, text)));
  const old = await soft(
    keys.map(async (key) => cache.get(key)),
    log,
  );
  const missing = texts.filter((_text, at) => !isvector(old[at]));
  const list = await request(embedder, missing, opts);
  const fresh = new Map(missing.map((text, at) => [text, list[at] ?? []]));
  await soft(
    keys.flatMap((key, at) => {
      const vector = fresh.get(texts[at] ?? '');
      return vector ? [cache.set(key, vector, ttl)] : [];
    }),
    log,
  );
  return texts.map((text, at) => {
    const value = old[at];
    return isvector(value) ? value : (fresh.get(text) ?? []);
  });
}

async function all(
  embedder: Embedder,
  texts: readonly string[],
  opts: EmbedOptions,
): Promise<Values> {
  opts.signal?.throwIfAborted();
  const once = [...new Set(texts)];
  const list = await lookup(embedder, once, opts);
  const known = new Map(once.map((text, at) => [text, list[at] ?? []]));
  return texts.map((text) => known.get(text) ?? []);
}

/**
 * Turns texts into vectors, which are close to each other if the texts mean
 * something similar. It needs no agent and no app. A text that is in the list
 * twice, or in the cache, is not sent again. If the cache fails, the embedder
 * is asked. Rejects if the embedder still fails after the retries, or does not
 * return one vector per text.
 *
 * @param embedder - For example `embedder(...)` of `@lyen/ai-sdk`.
 * @param text - One text, or a list of them.
 * @param opts - Retries, a cache and a signal.
 * @returns One vector for a text, or a list in the same order for a list.
 *
 * @example
 * ```ts
 * const cached = { cache: createCache(), ttl: 86_400_000 };
 * const [cat, dog] = await embed(embedder, ["A cat", "A dog"], { cached });
 * const pet = await embed(embedder, "A pet", { cached });
 * ```
 */
export function embed(
  embedder: Embedder,
  text: string,
  opts?: EmbedOptions,
): Promise<readonly number[]>;
export function embed(
  embedder: Embedder,
  texts: readonly string[],
  opts?: EmbedOptions,
): Promise<readonly (readonly number[])[]>;
export async function embed(
  embedder: Embedder,
  text: string | readonly string[],
  opts: EmbedOptions = {},
): Promise<readonly number[] | Values> {
  if (typeof text !== 'string') {
    return all(embedder, text, opts);
  }
  const [vector = []] = await all(embedder, [text], opts);
  return vector;
}

/**
 * Tells how close two vectors are (cosine similarity). Throws if they do not
 * have the same length, because then they are from different models.
 *
 * @param left - A vector.
 * @param right - Another one from the same embedder.
 * @returns 1 for the same direction, 0 for nothing in common, and -1 for the opposite.
 *
 * @example
 * ```ts
 * const [cat, kitten] = await embed(embedder, ["cat", "kitten"]);
 * const close = similarity(cat ?? [], kitten ?? []);
 * ```
 */
export function similarity(left: readonly number[], right: readonly number[]): number {
  if (left.length !== right.length) {
    throw new Error(`Vectors of length ${left.length} and ${right.length} cannot be compared`);
  }
  let sum = 0;
  for (const [at, value] of left.entries()) {
    sum += value * (right[at] ?? 0);
  }
  const size = Math.hypot(...left) * Math.hypot(...right);
  return size === 0 ? 0 : sum / size;
}

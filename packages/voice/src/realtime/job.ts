import { aborted, queue } from '#src/queue';
import type { Queue } from '#src/queue';
import type { LivePart } from '#src/live';

type Job = {
  readonly parts: Queue<LivePart>;
  /** Resolves once the server can give another answer. */
  readonly free: PromiseWithResolvers<boolean>;
  /** The items in it. */
  readonly items: string[];
};

/** The answer that the server works on. It gives only one at a time. */
export type Desk = {
  /**
   * Gives the parts of an answer, once no other one is given. `ask` asks the server for it, and
   * `cancel` is called if the parts are not read to the end.
   */
  readonly work: (
    signal: AbortSignal,
    ask: () => void,
    cancel: () => void,
  ) => AsyncGenerator<LivePart>;
  readonly push: (part: LivePart) => void;
  /** Notes an item of the answer. */
  readonly add: (id: string) => void;
  /** Returns the items of the answer. */
  readonly items: () => readonly string[];
  /** Gives the answer up. The server may still be at it. */
  readonly fail: (error: unknown) => void;
  /** The server is done with it. */
  readonly free: (...error: readonly [error?: unknown]) => void;
  /** Nobody gets an answer any more. */
  readonly lose: (error: unknown) => void;
};

/**
 * Makes a place for one answer at a time.
 *
 * @returns The place.
 */
export function createDesk(): Desk {
  const now: { job?: Job | undefined; lost?: { readonly error: unknown } } = {};

  function free(...error: readonly [error?: unknown]): void {
    const { job } = now;
    now.job = undefined;
    job?.parts.end(...error);
    job?.free.resolve(true);
  }
  async function* work(
    signal: AbortSignal,
    ask: () => void,
    cancel: () => void,
  ): AsyncGenerator<LivePart> {
    const over = aborted(signal);
    while (now.job) {
      await Promise.race([now.job.free.promise, over]);
    }
    signal.throwIfAborted();
    if (now.lost) {
      throw now.lost.error;
    }
    const job: Job = { parts: queue(over), free: Promise.withResolvers(), items: [] };
    now.job = job;
    ask();
    try {
      yield* job.parts.items;
    } finally {
      if (now.job === job) {
        cancel();
      }
    }
  }
  const desk: Desk = {
    work,
    push: (part) => {
      now.job?.parts.push(part);
    },
    add: (id) => {
      now.job?.items.push(id);
    },
    items: () => now.job?.items ?? [],
    fail: (error) => {
      now.job?.parts.end(error);
    },
    free,
    lose: (error) => {
      now.lost = { error };
      free(error);
    },
  };
  return desk;
}

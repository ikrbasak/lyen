/** Items that one side adds and another one reads once, in order. */
export type Queue<TItem> = {
  readonly items: AsyncIterableIterator<TItem>;
  readonly push: (item: TItem) => void;
  /** Ends it once all items are read, with an error if there is one. Only the first time counts. */
  readonly end: (error?: unknown) => void;
  /** Whether an unread item is like this. */
  readonly has: (test: (item: TItem) => boolean) => boolean;
  /** Throws away the unread items that are like this. */
  readonly drop: (test: (item: TItem) => boolean) => void;
};

type End = { readonly error?: unknown };

/**
 * Makes a queue.
 *
 * @param over - Rejects when nobody may wait any longer.
 * @returns The queue.
 */
export function queue<TItem>(over?: Promise<never>): Queue<TItem> {
  const items: TItem[] = [];
  const now: { end?: End } = {};
  let bell = Promise.withResolvers<boolean>();

  function ring(): void {
    bell.resolve(true);
    bell = Promise.withResolvers<boolean>();
  }
  async function* read(): AsyncGenerator<TItem> {
    for (;;) {
      if (items.length > 0) {
        yield* items.splice(0, 1);
      } else if (now.end) {
        if ('error' in now.end) {
          throw now.end.error;
        }
        return;
      } else {
        await (over ? Promise.race([bell.promise, over]) : bell.promise);
      }
    }
  }
  const res: Queue<TItem> = {
    items: read(),
    push: (item) => {
      items.push(item);
      ring();
    },
    end: (...error) => {
      now.end ??= error.length > 0 ? { error: error[0] } : {};
      ring();
    },
    has: (test) => items.some((item) => test(item)),
    drop: (test) => {
      items.splice(0, items.length, ...items.filter((item) => !test(item)));
    },
  };
  return res;
}

/**
 * Makes a promise that only rejects, when a signal aborts.
 *
 * @param signal - The signal.
 * @returns The promise. Nobody has to handle it.
 */
export async function aborted(signal: AbortSignal): Promise<never> {
  const { promise, reject } = Promise.withResolvers<never>();
  void Promise.allSettled([promise]);
  if (signal.aborted) {
    reject(signal.reason);
  }
  signal.addEventListener(
    'abort',
    () => {
      reject(signal.reason);
    },
    { once: true },
  );
  return promise;
}

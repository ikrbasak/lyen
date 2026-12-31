import { setTimeout } from 'node:timers/promises';

/** A wait that ends early when it rings. */
export type Bell = {
  readonly ring: () => void;
  readonly wait: (delay: number) => Promise<void>;
};

// Ringing before the wait counts too, so nothing that happens meanwhile is missed.
export function createBell(): Bell {
  let now = Promise.withResolvers<boolean>();
  const res: Bell = {
    ring: () => {
      now.resolve(true);
    },
    wait: async (delay) => {
      const over = new AbortController();
      await Promise.race([
        now.promise,
        Promise.allSettled([setTimeout(delay, true, { signal: over.signal })]),
      ]);
      over.abort();
      now = Promise.withResolvers<boolean>();
    },
  };
  return res;
}

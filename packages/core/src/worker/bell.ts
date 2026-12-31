/** Something to wait for that is at hand sooner when it rings. */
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
      const time = setTimeout(now.resolve, Math.max(delay, 0), true);
      await now.promise;
      clearTimeout(time);
      now = Promise.withResolvers<boolean>();
    },
  };
  return res;
}

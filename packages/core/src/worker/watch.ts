import { createBell } from '#src/worker/bell';
import type { Hub } from '#src/worker/hub';

const cfg = { topic: 'end/', poll: 1000 } as const;

// Tells everyone who waits for a run to look at it again.
export async function announce({ waiting, events, log }: Hub, id: string): Promise<void> {
  for (const wake of waiting.get(id) ?? []) {
    wake();
  }
  try {
    await events?.publish(cfg.topic + id, {});
  } catch (error) {
    // Those who wait also look by themselves.
    log.warn({ run: id, err: error }, 'Events failed');
  }
}

type Close = () => Promise<void>;

async function hear({ events, log }: Hub, id: string, wake: () => void): Promise<Close> {
  try {
    const close = await events?.subscribe(cfg.topic + id, wake);
    return async () => close?.();
  } catch (error) {
    log.warn({ run: id, err: error }, 'Events failed');
    return async () => {
      // There is nothing to close.
    };
  }
}

/**
 * Looks at a run again and again, whenever something may have changed.
 *
 * @param hub - The app.
 * @param id - The run.
 * @param opts - How to look, and when to give up.
 * @returns What `look` finds first.
 */
export async function watch<TFound>(
  hub: Hub,
  id: string,
  opts: {
    readonly look: () => Promise<TFound | undefined>;
    readonly signal: AbortSignal | undefined;
  },
): Promise<TFound> {
  const { look, signal } = opts;
  const { waiting } = hub;
  const { ring, wait } = createBell();
  const all = waiting.get(id) ?? new Set();
  waiting.set(id, all.add(ring));
  signal?.addEventListener('abort', ring);
  const close = await hear(hub, id, ring);
  try {
    for (;;) {
      signal?.throwIfAborted();
      const found = await look();
      if (found !== undefined) {
        return found;
      }
      await wait(cfg.poll);
    }
  } finally {
    signal?.removeEventListener('abort', ring);
    all.delete(ring);
    if (all.size === 0 && waiting.get(id) === all) {
      waiting.delete(id);
    }
    await Promise.allSettled([close()]);
  }
}

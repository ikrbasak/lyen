import { setTimeout } from 'node:timers/promises';
import type { Desk } from '#src/bridge/desk';
import type { Sheet } from '#src/bridge/sheet';
import { PlatformError } from '#src/error';
import type { Place, Post } from '#src/platform';

// Whether the message is not there or cannot be changed, so that trying again is of no use.
export function hopeless(error: unknown): boolean {
  return error instanceof PlatformError && ['gone', 'refused'].includes(error.reason);
}

// Waits as long as the platform says, and tries again.
export async function patient<TData>(
  work: () => Promise<TData>,
  signal: AbortSignal,
): Promise<TData> {
  for (;;) {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof PlatformError) || error.reason !== 'limited') {
        throw error;
      }
      await setTimeout(error.after, undefined, { signal });
    }
  }
}

/** Works on messages of a platform, within its limits. A post is made anew for each try. */
export type Hand = {
  /** `again` says that it may have been sent before, so nobody knows what it says now. */
  readonly send: (key: string, make: () => Post, again: boolean) => Promise<string>;
  /** Changes a message, unless it is like that already or cannot be changed. */
  readonly change: (id: string, make: () => Post) => Promise<void>;
  readonly remove: (id: string) => Promise<void>;
  /** Looks for a message that may have been written just before a crash. */
  readonly seek: (open: NonNullable<Sheet['open']>) => Promise<string | undefined>;
};

type Spot = { readonly place: Place; readonly signal: AbortSignal };

export function createHand({ platform, log }: Desk, { place, signal }: Spot): Hand {
  // What each message says now.
  const shown = new Map<string, string>();
  const res: Hand = {
    send: async (key, make, again) =>
      patient(async () => {
        const post = make();
        const id = await platform.send(place, post, { key, signal });
        shown.set(id, again ? '' : JSON.stringify(post));
        return id;
      }, signal),
    change: async (id, make) => {
      const { edit } = platform;
      if (!edit || shown.get(id) === JSON.stringify(make())) {
        return;
      }
      try {
        await patient(async () => {
          const post = make();
          await edit(place, id, post, { signal });
          shown.set(id, JSON.stringify(post));
        }, signal);
      } catch (error) {
        if (!hopeless(error)) {
          throw error;
        }
        shown.set(id, JSON.stringify(make()));
        log.warn({ err: error }, 'A message could not be changed');
      }
    },
    remove: async (id) => {
      const { remove } = platform;
      try {
        await (remove && patient(async () => remove(place, id, { signal }), signal));
      } catch (error) {
        if (!hopeless(error)) {
          throw error;
        }
      }
    },
    seek: async (open) => {
      const { find } = platform;
      const look = async (): Promise<string | undefined> => find?.(place, open, { signal });
      const [found] = await Promise.allSettled([patient(look, signal)]);
      if (found.status === 'rejected') {
        signal.throwIfAborted();
        const err: unknown = found.reason;
        log.warn({ err }, 'Nobody knows whether a message was written. It may come twice');
      }
      return found.status === 'fulfilled' ? found.value : undefined;
    },
  };
  return res;
}

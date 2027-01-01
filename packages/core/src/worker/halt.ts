import { StoppedError } from '#src/run/error';
import type { Row } from '#src/run/record';
import type { Store } from '#src/service/store';

const cfg = { root: 'halt/', beats: 3 } as const;

type Run = Pick<Row, 'id' | 'from'>;

export function haltkey(id: string): string {
  return `${cfg.root}${encodeURIComponent(id)}`;
}

// Asks whichever process has a run, or takes it next, to stop it. A later run with the same id has another `from`.
export async function request(store: Store, { id, from }: Run): Promise<void> {
  await store.set(haltkey(id), from);
}

// Whether someone has asked to stop a run.
export async function requested(store: Store, { id, from }: Run): Promise<boolean> {
  return (await store.get(haltkey(id))) === from;
}

/** Looks now and then whether an active run must stop. */
export type Guard = {
  readonly signal: AbortSignal;
  readonly close: () => void;
};

/**
 * Lets others stop a run that this process has, even if they cannot reach it.
 *
 * @param store - Shared by all processes.
 * @param run - The run.
 * @param opts - How to look.
 * @param opts.ttl - How long its lease is. It looks as often as that is renewed.
 * @param opts.ends - What else ends the run.
 * @returns A signal that aborts when it must stop, and a function that ends the looking.
 */
export function guard(
  store: Store,
  run: Run,
  { ttl, ends }: { readonly ttl: number; readonly ends: readonly (AbortSignal | undefined)[] },
): Guard {
  const stop = new AbortController();
  async function look(): Promise<void> {
    // A store that fails for a moment is asked again.
    const [res] = await Promise.allSettled([requested(store, run)]);
    if (res.status === 'fulfilled' && res.value) {
      stop.abort(new StoppedError(run.id));
    }
  }
  const timer = setInterval(() => {
    void look();
  }, ttl / cfg.beats);
  const res: Guard = {
    signal: AbortSignal.any([...ends, stop.signal].filter((end) => end !== undefined)),
    close: () => {
      clearInterval(timer);
    },
  };
  return res;
}

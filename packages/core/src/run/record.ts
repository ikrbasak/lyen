import type { Message } from '#src/agent/message';
import type { Store } from '#src/service/store';

/**
 * How a saved run ended up. A run that is `running` but not active in any
 * process was cut off, for example by a crash.
 */
export type Status = 'running' | 'paused' | 'stopped' | 'failed';

/** A saved run, as listed by `app.runs`. */
export interface RunInfo {
  readonly id: string;
  /** The key the tool is registered under. */
  readonly name: string;
  readonly status: Status;
  /** When it was last saved, in milliseconds since 1970. */
  readonly time: number;
  /** What a paused run is waiting for. */
  readonly question: unknown;
}

/** Everything needed to continue a run. */
export interface Saved extends RunInfo {
  readonly input: unknown;
  readonly state: unknown;
  /** Nudges that the run has not read yet. */
  readonly inbox: readonly Message[];
}

const prefix = 'run/';

// Leaves out the input and progress, which can be large.
function brief({ id, name, status, time, question }: Saved): RunInfo {
  return { id, name, status, time, question };
}

function issaved(value: unknown): value is Saved {
  return typeof value === 'object' && value !== null && 'status' in value && 'inbox' in value;
}

/** The saved runs of one app. */
export interface Records {
  read(id: string): Promise<Saved | undefined>;
  write(run: Saved): Promise<void>;
  drop(id: string): Promise<void>;
  list(): Promise<readonly RunInfo[]>;
}

export function records(store: Store): Records {
  const res: Records = {
    read: async (id) => {
      const value = await store.get(prefix + id);
      return issaved(value) ? value : undefined;
    },
    write: async (run) => store.set(prefix + run.id, run),
    drop: async (id) => store.delete(prefix + id),
    list: async () => {
      const entries = await store.list(prefix);
      return entries
        .map(({ value }) => value)
        .filter((value) => issaved(value))
        .map((run) => brief(run));
    },
  };
  return res;
}

/**
 * Makes writes happen one after another. Calls that arrive during a write share
 * the next one, so parallel work neither overtakes itself nor floods the store.
 *
 * @param write - Writes the latest state.
 * @returns A function that resolves once the state at the time of the call is written.
 */
export function series(write: () => Promise<void>): () => Promise<void> {
  const state: { now?: Promise<void> | undefined; next?: Promise<void> | undefined } = {};
  async function turn(): Promise<void> {
    await Promise.allSettled([state.now]);
    state.next = undefined;
    state.now = write();
    await state.now;
  }
  return async () => {
    state.next ??= turn();
    await state.next;
  };
}

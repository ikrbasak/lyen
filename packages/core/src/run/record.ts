import type { Message } from '#src/agent/message';
import { NotFoundError } from '#src/run/error';
import type { Store } from '#src/service/store';
import type { Bag } from '#src/tool/exec';

/**
 * How a saved run ended up. A `queued` run waits for a worker. A run that is `running` but not active in any
 * process was cut off, for example by a crash.
 */
export type Status = 'queued' | 'running' | 'paused' | 'stopped' | 'failed';

/** A saved run, as listed by `app.runs`. */
export type RunInfo = {
  readonly id: string;
  /** The key the tool is registered under. */
  readonly name: string;
  readonly status: Status;
  /** When it was last saved, in milliseconds since 1970. */
  readonly time: number;
  /** What a paused run is waiting for. */
  readonly question: unknown;
  /** When a queued or sleeping run goes on, in milliseconds since 1970. */
  readonly until?: number | undefined;
  /** Why a run failed, or why it is tried again. */
  readonly error?: string | undefined;
};

/** What a worker needs to know about a queued run. */
export type Job = {
  readonly context?: Bag | undefined;
  /** How often it has started since it last paused. */
  readonly tries: number;
  readonly retry: { readonly max: number; readonly delay: number };
  /** The answer a paused run goes on with. */
  readonly answer?: { readonly value: unknown } | undefined;
  /** For how many milliseconds the result is kept. */
  readonly keep?: number | undefined;
};

/** Everything needed to continue a run. */
export type Saved = {
  readonly input: unknown;
  readonly state: unknown;
  /** Nudges that the run has not read yet. */
  readonly inbox: readonly Message[];
  /** Only for a run that was queued. */
  readonly job?: Job | undefined;
} & RunInfo;

const prefix = 'run/';

// Leaves out the input and progress, which can be large.
function brief({ id, name, status, time, question, until, error }: Saved): RunInfo {
  const info = { id, name, status, time, question, ...(error === undefined ? {} : { error }) };
  const waits = status === 'queued' || status === 'paused';
  return waits && until !== undefined ? { ...info, until } : info;
}

function issaved(value: unknown): value is Saved {
  return typeof value === 'object' && value !== null && 'status' in value && 'inbox' in value;
}

/** The saved runs of one app. */
export type Records = {
  read(id: string): Promise<Saved | undefined>;
  write(run: Saved): Promise<void>;
  /** Writes a new run, unless there is one with its id. */
  add(run: Saved): Promise<boolean>;
  /** Leaves a message for when the run goes on. */
  note(id: string, message: Message): Promise<void>;
  drop(id: string): Promise<void>;
  all(): Promise<readonly Saved[]>;
  list(): Promise<readonly RunInfo[]>;
};

export function records(store: Store): Records {
  const res: Records = {
    read: async (id) => {
      const value = await store.get(prefix + id);
      return issaved(value) ? value : undefined;
    },
    write: async (run) => store.set(prefix + run.id, run),
    note: async (id, message) => {
      const old = await res.read(id);
      if (!old) {
        throw new NotFoundError('run', id);
      }
      await res.write({ ...old, inbox: [...old.inbox, message] });
    },
    add: async (run) => store.add(prefix + run.id, run),
    drop: async (id) => store.delete(prefix + id),
    all: async () => {
      const entries = await store.list(prefix);
      return entries.map(({ value }) => value).filter((value) => issaved(value));
    },
    list: async () => {
      const all = await res.all();
      return all.map((run) => brief(run));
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

import type { Message } from '#src/agent/message';
import { NotFoundError } from '#src/run/error';
import { progress } from '#src/run/progress';
import type { Progress, Reached } from '#src/run/progress';
import { pages } from '#src/service/pages';
import type { Tags } from '#src/service/trace';
import type { Store } from '#src/service/store';
import type { Part } from '#src/talk/box';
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
  /** When its status last changed, in milliseconds since 1970. */
  readonly time: number;
  /** What a paused run is waiting for. */
  readonly question: unknown;
  /** When a queued or sleeping run goes on, in milliseconds since 1970. */
  readonly until?: number | undefined;
  /** Why a run failed, or why it is tried again. */
  readonly error?: string | undefined;
};

/** Which of the saved runs to list. */
export type RunFilter = {
  /** The name that `app.run` takes. */
  readonly name?: string;
  /** One status, or any of several. */
  readonly status?: Status | readonly Status[];
  /** The most runs to return. All by default. */
  readonly first?: number;
  /** Goes on after the run with this id, the last one of the page before. */
  readonly after?: string;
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
  /** Labels for traces. */
  readonly tags?: Tags | undefined;
  /** The conversation it was started for. */
  readonly talk?: Part | undefined;
};

/** What is saved about a run, besides its progress. It is written only when the status changes. */
export type Row = {
  readonly input: unknown;
  /** Nudges that the run has not read yet. */
  readonly inbox: readonly Message[];
  /** Only for a run that was queued. */
  readonly job?: Job | undefined;
  /** Progress from before this turn belongs to an earlier run with the same id. */
  readonly from: string;
  /** The last entry of the progress that `inbox` and the answer in `job` know of. */
  readonly last: string;
} & RunInfo;

/** Everything needed to continue a run. */
export type Saved = {
  readonly state: unknown;
  /** The number of the next piece of progress. */
  readonly next: number;
} & Row;

const prefix = 'run/';

// Leaves out the input, which can be large.
function brief({ id, name, status, time, question, until, error }: Row): RunInfo {
  const info = { id, name, status, time, question, ...(error === undefined ? {} : { error }) };
  const waits = status === 'queued' || status === 'paused';
  return waits && until !== undefined ? { ...info, until } : info;
}

function isrow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && 'status' in value && 'inbox' in value;
}

function merge(run: Row, now: Reached | undefined): Saved {
  const { state, next } = now ?? { state: undefined, next: 0 };
  if (!now || now.last <= run.last) {
    return { ...run, state, next };
  }
  // The run was cut off after it had read the answer, and maybe some nudges.
  return { ...run, ...now, job: run.job && { ...run.job, answer: undefined } };
}

/** The saved runs of one app. */
export type Records = {
  readonly progress: Progress;
  read(id: string): Promise<Saved | undefined>;
  /** Reads a run without its progress. */
  peek(id: string): Promise<Row | undefined>;
  /** Reads the value of an entry of the store, if it is a run. */
  row(value: unknown): Row | undefined;
  write(run: Row & Partial<Saved>): Promise<void>;
  /** Writes a run whose status has just changed, so its time is now. */
  turn(run: Row & Partial<Saved>): Promise<void>;
  /** Writes a new run, unless there is one with its id. */
  add(run: Row): Promise<boolean>;
  /** Leaves a message for when the run goes on. */
  note(id: string, message: Message): Promise<void>;
  drop(id: string): Promise<void>;
  all(): Promise<readonly Row[]>;
  list(filter?: RunFilter): Promise<readonly RunInfo[]>;
};

// `tell` hears of each status that is written.
export function records(store: Store, tell?: (run: Row, fresh: boolean) => void): Records {
  const log = progress(store);
  const res: Records = {
    progress: log,
    read: async (id) => {
      const [run, reached] = await Promise.all([res.peek(id), log.read(id)]);
      const now = run && reached(run.from);
      if (!run || now || run.last === run.from) {
        return run && merge(run, now);
      }
      // Starting over would repeat work, so it is an error, unless the run has just ended.
      const old = await res.peek(id);
      if (old) {
        throw new Error(`The saved progress of run ${id} is missing`);
      }
      return old;
    },
    row: (value) => (isrow(value) ? value : undefined),
    peek: async (id) => res.row(await store.get(prefix + id)),
    write: async ({ state: _state, next: _next, ...run }) => {
      await store.set(prefix + run.id, run);
      tell?.(run, false);
    },
    turn: async (run) => {
      await res.write({ ...run, time: Date.now() });
    },
    note: async (id, message) => {
      const old = await res.read(id);
      if (!old) {
        throw new NotFoundError('run', id);
      }
      await res.write({ ...old, inbox: [...old.inbox, message] });
    },
    add: async (run) => {
      const fresh = await store.add(prefix + run.id, run);
      if (fresh) {
        tell?.(run, true);
      }
      return fresh;
    },
    drop: async (id) => {
      await store.delete(prefix + id);
      await log.clear(id);
    },
    all: async () => {
      const entries = await store.list(prefix);
      return entries.map(({ value }) => value).filter((value) => isrow(value));
    },
    list: async ({ name, status, first = Infinity, after } = {}) => {
      const wanted = new Set(typeof status === 'string' ? [status] : status);
      const found: RunInfo[] = [];
      const from = after === undefined ? '' : prefix + after;
      // Some at a time, so that a short page of many runs does not read them all.
      for await (const { value } of first > 0 ? pages(store, prefix, { after: from }) : []) {
        const fits = isrow(value) && (name === undefined || value.name === name);
        if (fits && (status === undefined || wanted.has(value.status))) {
          found.push(brief(value));
        }
        if (found.length >= first) {
          break;
        }
      }
      return found;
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

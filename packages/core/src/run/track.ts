import type { Message } from '#src/agent/message';
import { BusyError, DeclinedError, NotFoundError, SuspendedError } from '#src/run/error';
import { ends as results } from '#src/run/end';
import type { Ends } from '#src/run/end';
import { records, series } from '#src/run/record';
import type { Records, RunInfo, Saved, Status } from '#src/run/record';
import { halt, open } from '#src/run/live';
import type { Live } from '#src/run/live';
import { reach } from '#src/run/remote';
import type { Scope } from '#src/run/scope';
import { createTape } from '#src/run/tape';
import type { Tape } from '#src/run/tape';
import type { Events } from '#src/service/events';
import type { Logger } from '#src/service/log';
import type { Store } from '#src/service/store';
import type { Bag } from '#src/tool/exec';

/**
 * What an app can do with runs of any tool.
 *
 * @example
 * ```ts
 * const waiting = (await app.runs()).filter(({ status }) => status === "paused");
 * ```
 */
export type Control = {
  /**
   * Stops an active run, and resolves once it has ended and its progress is
   * saved. Reaches other processes when the app has `events`. The run rejects with a {@link StoppedError}.
   * Rejects with a {@link NotFoundError} if the run is not active.
   *
   * @example
   * ```ts
   * await app.stop(stream.id);
   * ```
   */
  stop: (id: string) => Promise<void>;
  /**
   * Sends a message to an agent while it works. The agent reads it before its
   * next step, without losing what it has done. A run that is not active reads
   * it when it goes on. Rejects with a {@link NotFoundError} if there is no such
   * run.
   *
   * @example
   * ```ts
   * await app.nudge(stream.id, "Only look at orders from this year.");
   * ```
   */
  nudge: (id: string, message: string | Message) => Promise<void>;
  /**
   * Lists the saved runs: paused, stopped, failed, or still running. Finished
   * runs are not kept.
   *
   * @example
   * ```ts
   * const waiting = (await app.runs()).filter(({ status }) => status === "paused");
   * ```
   */
  runs: () => Promise<readonly RunInfo[]>;
  /**
   * Forgets a saved run that will not go on. Rejects with a {@link BusyError}
   * if it is active.
   *
   * @example
   * ```ts
   * await app.drop(id);
   * ```
   */
  drop: (id: string) => Promise<void>;
};

/** One call of a tool by an app. */
export type Call = {
  readonly name: string;
  readonly input: unknown;
  readonly context: Bag | undefined;
  /** The saved run this one goes on from. */
  readonly old?: Saved;
  /** Aborts when another process has taken over a queued run. */
  readonly lost?: AbortSignal | undefined;
};

type Work = (call: Call, scope: Scope) => Promise<unknown>;

/** The runs of one app, active and saved. */
export type Tracker = {
  readonly saved: Records;
  readonly ends: Ends;
  readonly go: Work;
  /** Reads a run to go on with. */
  readonly load: (name: string, id: string) => Promise<Saved>;
  /** What a run of this process does, if it is active. */
  readonly tape: (name: string, id: string) => Tape | undefined;
} & Control;

// The record of one run while it is active.
type Entry = {
  readonly save: (state: unknown) => Promise<void>;
  readonly finish: (data: unknown) => Promise<void>;
  readonly fail: (error: unknown, stopped: boolean) => Promise<void>;
};

function entry(
  { saved, ends }: Pick<Tracker, 'saved' | 'ends'>,
  { name, input, old, lost }: Call,
  run: Pick<Scope, 'id' | 'state'> & Pick<Live, 'inbox'>,
): Entry {
  const { id, inbox } = run;
  const now = { state: run.state, dirty: false, open: true };
  async function write(status: Status, paused?: SuspendedError, error?: string): Promise<void> {
    if (lost?.aborted === true) {
      return;
    }
    const record = { id, name, input, status, time: Date.now(), state: now.state, inbox };
    const question = paused?.question;
    const until = paused ? paused.until : old?.until;
    // The answer is part of the progress from here on.
    const job = old?.job && { ...old.job, answer: undefined };
    await saved.write({ ...record, question, until, job, error });
  }
  const flush = series(async () => write('running'));
  const res: Entry = {
    save: async (state) => {
      // Work that outlives its timeout must not touch a run that has ended.
      if (now.open) {
        Object.assign(now, { state, dirty: true });
        await flush();
      }
    },
    finish: async (data) => {
      now.open = false;
      if ((now.dirty || old) && lost?.aborted !== true) {
        const { keep = 0 } = old?.job ?? {};
        if (keep > 0) {
          await ends.write(id, { name, data, until: Date.now() + keep });
        }
        await saved.drop(id);
      }
    },
    fail: async (error, stopped) => {
      now.open = false;
      if (error instanceof SuspendedError) {
        now.state = error.state;
        await write('paused', error);
      } else if (error instanceof DeclinedError) {
        await saved.drop(id);
      } else if (stopped) {
        await write('stopped');
      } else if (now.dirty || (old && old.status !== 'paused')) {
        await write('failed', undefined, error instanceof Error ? error.message : String(error));
      }
    },
  };
  return res;
}

type Shared = {
  readonly store: Store;
  readonly events: Events | undefined;
  readonly log: Logger;
};

// Runs a tool, and keeps its record and its tape.
async function track(
  { saved, ends, work }: Pick<Tracker, 'saved' | 'ends'> & { readonly work: Work },
  call: Call,
  scope: Scope,
  { inbox, stop, tape }: Live,
): Promise<unknown> {
  const signal = AbortSignal.any([scope.signal, stop.signal]);
  const { id, state } = scope;
  const record = entry({ saved, ends }, call, { id, state, inbox });
  try {
    const { save } = record;
    const emit: Scope['emit'] = (event) => {
      tape.push(event);
      scope.emit?.(event);
    };
    const data = await work(call, { ...scope, signal, save, emit, inbox: () => inbox.splice(0) });
    await record.finish(data);
    tape.end({ ok: true, data });
    return data;
  } catch (error) {
    await record.fail(error, signal.aborted);
    const ended = stop.signal.aborted && !(error instanceof SuspendedError);
    const reason: unknown = ended ? stop.signal.reason : error;
    tape.end({ ok: false, error: reason });
    throw reason;
  }
}

export function tracker(shared: Shared, work: Work): Tracker {
  const { store, events, log } = shared;
  const ends = results(store, log);
  const saved = records(store);
  const live = new Map<string, Live>();

  function free(id: string): void {
    if (live.has(id)) {
      throw new BusyError(id);
    }
  }

  const res: Tracker = {
    saved,
    ends,
    go: async (call, scope) => {
      const { id } = scope;
      free(id);
      const inbox = [...(call.old?.inbox ?? [])];
      const { name } = call;
      const self: Live = { name, stop: new AbortController(), inbox, tape: createTape() };
      live.set(id, self);
      void open(shared, id, self);
      try {
        return await track({ saved, ends, work }, call, scope, self);
      } finally {
        live.delete(id);
        // If the store failed, nothing else has said so.
        self.tape.end({ ok: false, error: 'The run could not be saved' });
      }
    },
    tape: (name, id) => {
      const self = live.get(id);
      return self?.name === name ? self.tape : undefined;
    },
    load: async (name, id) => {
      free(id);
      const old = await saved.read(id);
      if (old?.name !== name) {
        throw new NotFoundError('run', id);
      }
      return old;
    },
    stop: async (id) => {
      const self = live.get(id);
      if (self) {
        await halt(id, self);
      } else if (!events || !(await reach(events, id, { type: 'stop' }))) {
        throw new NotFoundError('run', id);
      }
    },
    nudge: async (id, text) => {
      const message: Message = typeof text === 'string' ? { role: 'user', content: text } : text;
      const self = live.get(id);
      if (self) {
        self.inbox.push(message);
        return;
      }
      const old = await saved.read(id);
      const idle = !events || (old !== undefined && old.status !== 'running');
      if (idle || !(await reach(events, id, { type: 'nudge', message }))) {
        await saved.note(id, message);
      }
    },
    runs: async () => saved.list(),
    drop: async (id) => {
      free(id);
      await saved.drop(id);
    },
  };
  return res;
}

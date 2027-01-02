import type { Message } from '#src/agent/message';
import type { Teller } from '#src/history/teller';
import { BusyError, NotFoundError, SuspendedError } from '#src/run/error';
import { ends as results } from '#src/run/end';
import type { Ends } from '#src/run/end';
import { entry } from '#src/run/entry';
import { records } from '#src/run/record';
import type { Records, RunFilter, RunInfo, Saved } from '#src/run/record';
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
 * const waiting = await app.runs({ status: "paused" });
 * ```
 */
export type Control = {
  /**
   * Stops an active run, and resolves once it has ended and its progress is
   * saved. The run rejects with a {@link StoppedError}. A run that is queued or paused, or whose
   * process is gone, does not start again. Rejects with a {@link NotFoundError} if the run has ended.
   *
   * Other processes hear of it at once when the app has `events`. Without them, or if the process
   * is gone or does not answer, stopping a queued run can take as long as the `lease` of its
   * worker. A run that was started with `app.run` in another process is only found with `events`.
   *
   * It does not check who asks: make sure that the run belongs to the caller.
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
   * It does not check who asks: make sure that the run belongs to the caller.
   *
   * @example
   * ```ts
   * await app.nudge(stream.id, "Only look at orders from this year.");
   * ```
   */
  nudge: (id: string, message: string | Message) => Promise<void>;
  /**
   * Forgets a saved run that will not go on. Rejects with a {@link BusyError}
   * if it is active.
   * It does not check who asks: make sure that the run belongs to the caller.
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
  /** Whether the run goes on from another state than the saved one. */
  readonly moved?: boolean;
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
  readonly runs: (filter?: RunFilter) => Promise<readonly RunInfo[]>;
} & Control;

type Shared = {
  readonly store: Store;
  readonly events: Events | undefined;
  readonly log: Logger;
  /** Writes the history, if the app has one. */
  readonly teller?: Teller | undefined;
};

// Runs a tool, and keeps its record and its tape.
async function track(
  {
    saved,
    ends,
    work,
    teller,
  }: Pick<Tracker, 'saved' | 'ends'> & Pick<Shared, 'teller'> & { readonly work: Work },
  call: Call,
  scope: Scope,
  { inbox, stop, tape }: Live,
): Promise<unknown> {
  const signal = AbortSignal.any([scope.signal, stop.signal]);
  const record = entry({ saved, ends }, call, { id: scope.id, inbox });
  teller?.begin(call, scope);
  try {
    const { save } = record;
    const emit: Scope['emit'] = (event) => {
      tape.push(event);
      scope.emit?.(event);
    };
    if (call.moved === true) {
      // First of all, so that a failure cannot bring the old progress back.
      await save(scope.state);
    }
    const data = await work(call, { ...scope, signal, save, emit, inbox: () => inbox.splice(0) });
    await record.finish(data);
    await teller?.done(call, scope, data);
    tape.end({ ok: true, data });
    return data;
  } catch (error) {
    await record.fail(error, signal.aborted);
    await teller?.fail(call, scope, { error, stopped: signal.aborted });
    const ended = stop.signal.aborted && !(error instanceof SuspendedError);
    const reason: unknown = ended ? stop.signal.reason : error;
    tape.end({ ok: false, error: reason });
    throw reason;
  }
}

export function tracker(shared: Shared, work: Work): Tracker {
  const { store, events, log, teller } = shared;
  const ends = results(store, log);
  const saved = records(store, teller?.row);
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
      const tape = createTape({ input: call.input, state: scope.state });
      const self: Live = { name, stop: new AbortController(), inbox, tape };
      live.set(id, self);
      void open(shared, id, self);
      try {
        return await track({ saved, ends, work, teller }, call, scope, self);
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
      const old = await saved.peek(id);
      const idle = !events || (old !== undefined && old.status !== 'running');
      if (idle || !(await reach(events, id, { type: 'nudge', message }))) {
        await saved.note(id, message);
      }
    },
    runs: async (filter) => saved.list(filter),
    drop: async (id) => {
      free(id);
      const old = teller && (await saved.peek(id));
      await saved.drop(id);
      if (old) {
        teller.drop(old);
      }
    },
  };
  return res;
}

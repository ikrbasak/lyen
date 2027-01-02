import type { Recorder, Told } from '#src/history/recorder';
import { DeclinedError, SuspendedError } from '#src/run/error';
import type { Row } from '#src/run/record';
import type { Scope } from '#src/run/scope';
import type { Call } from '#src/run/track';
import type { WorkKind } from '#src/workload';

/** Tells the history what happens to the runs of an app. */
export type Teller = {
  /** A status was saved. A `fresh` run is new, and may be written late. */
  readonly row: (run: Row, fresh: boolean) => void;
  readonly begin: (call: Call, scope: Scope) => void;
  /** Resolves once the end is in the history, or after a few seconds. Never rejects. */
  readonly done: (call: Call, scope: Scope, data: unknown) => Promise<void>;
  readonly fail: (call: Call, scope: Scope, why: Why) => Promise<void>;
  /** Someone has removed a run that was not over. */
  readonly drop: (run: Row) => void;
};

type Why = { readonly error: unknown; readonly stopped: boolean };

function outcome({ error, stopped }: Why): Pick<Told, 'status' | 'error' | 'question'> {
  if (error instanceof SuspendedError) {
    return { status: 'paused', question: error.question };
  }
  if (stopped) {
    return { status: 'stopped' };
  }
  const text = error instanceof Error ? error.message : String(error);
  return { status: error instanceof DeclinedError ? 'stopped' : 'failed', error: text };
}

// The clock of another machine can be ahead. What follows from its record is later than that.
function after(time = 0): number {
  return Math.max(Date.now(), time);
}

export function teller(recorder: Recorder, kind: (name: string) => WorkKind): Teller {
  function told(run: Row): Omit<Told, 'status'> {
    const { id, name, input, question, error, job, time } = run;
    return {
      id,
      name,
      kind: kind(name),
      tags: job?.tags,
      input,
      question,
      error,
      time: after(time),
    };
  }
  function active({ name, input, old }: Call, { id, tags }: Scope): Omit<Told, 'status'> {
    return { id, name, kind: kind(name), tags, input, time: after(old?.time) };
  }
  async function end(
    call: Call,
    scope: Scope,
    how: Partial<Told> & Pick<Told, 'status'>,
  ): Promise<void> {
    if (call.lost?.aborted === true) {
      recorder.leave(scope.id);
      return;
    }
    recorder.tell({ ...active(call, scope), ...how });
    await recorder.settled();
  }
  const res: Teller = {
    row: (run, fresh) => {
      const { status, time } = run;
      recorder.tell({ ...told(run), status, ...(fresh && { time }) });
    },
    begin: (call, scope) => {
      recorder.tell({ ...active(call, scope), status: 'running' });
    },
    done: async (call, scope, data) => end(call, scope, { status: 'done', data }),
    fail: async (call, scope, why) => end(call, scope, outcome(why)),
    drop: (run) => {
      if (run.status !== 'failed' && run.status !== 'stopped') {
        recorder.tell({ ...told(run), status: 'stopped' });
      }
    },
  };
  return res;
}

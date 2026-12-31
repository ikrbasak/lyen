import { DeclinedError, SuspendedError } from '#src/run/error';
import type { Live } from '#src/run/live';
import { turnof } from '#src/run/progress';
import type { Start } from '#src/run/progress';
import { series } from '#src/run/record';
import type { Status } from '#src/run/record';
import type { Scope } from '#src/run/scope';
import type { Call, Tracker } from '#src/run/track';

// The record of one run while it is active.
export type Entry = {
  readonly save: (state: unknown) => Promise<void>;
  readonly finish: (data: unknown) => Promise<void>;
  readonly fail: (error: unknown, stopped: boolean) => Promise<void>;
};

type Why = {
  readonly paused?: SuspendedError;
  readonly error?: string;
};

type Place = Pick<Tracker, 'saved' | 'ends'>;
type Self = Pick<Scope, 'id'> & Pick<Live, 'inbox'>;

// Writes the progress of a run, one entry after another.
type Journal = {
  /** Takes the latest progress, without writing it. */
  readonly change: (state: unknown) => void;
  /** Writes what is not written yet. */
  readonly flush: () => Promise<void>;
  readonly changed: () => boolean;
};

type Around = {
  /** Returns whether the entry may be written. */
  readonly before: () => Promise<boolean>;
  readonly after: (key: string) => void;
} & Pick<Self, 'inbox'>;

function journal({ saved }: Place, start: Start, { inbox, before, after }: Around): Journal {
  const write = saved.progress.open(start);
  const now = { state: undefined as unknown, changes: 0, written: 0 };
  const put = series(async () => {
    if (await before()) {
      const { state, changes } = now;
      after(await write(state, inbox));
      now.written = changes;
    }
  });
  return {
    change: (state): void => {
      now.state = state;
      now.changes += 1;
    },
    flush: async (): Promise<void> => {
      if (now.changes !== now.written) {
        await put();
      }
    },
    changed: () => now.changes > 0,
  };
}

export function entry(place: Place, { name, input, old, lost }: Call, { id, inbox }: Self): Entry {
  const { saved, ends } = place;
  const from = old?.from ?? turnof();
  // Whether the record says that the run is active.
  let listed = old?.status === 'running';
  let open = true;
  const now = { last: old?.last ?? from, own: false };

  async function write(status: Status, { paused, error }: Why = {}): Promise<void> {
    if (lost?.aborted === true) {
      return;
    }
    const { last, own } = now;
    const question = paused?.question;
    const until = paused ? paused.until : old?.until;
    // Once there is new progress, the answer is part of it.
    const job = own && old?.job ? { ...old.job, answer: undefined } : old?.job;
    const record = { id, name, input, status, time: Date.now(), inbox, from, last };
    await saved.write({ ...record, question, until, job, error });
  }

  const start = { id, from, last: now.last, next: old?.next ?? 0 };
  const log = journal(place, start, {
    inbox,
    before: async () => {
      if (!listed) {
        await write('running');
        listed = true;
      }
      return lost?.aborted !== true;
    },
    after: (last) => {
      Object.assign(now, { last, own: true });
    },
  });

  const res: Entry = {
    save: async (state) => {
      // Work that outlives its timeout must not touch a run that has ended.
      if (open) {
        log.change(state);
        await log.flush();
      }
    },
    finish: async (data) => {
      open = false;
      // A write that is still on its way must not come after the end.
      await Promise.allSettled([log.flush()]);
      if ((log.changed() || old) && lost?.aborted !== true) {
        const { keep = 0 } = old?.job ?? {};
        if (keep > 0) {
          await ends.write(id, { name, data, until: Date.now() + keep });
        }
        await saved.drop(id);
      }
    },
    fail: async (error, stopped) => {
      open = false;
      if (error instanceof SuspendedError) {
        log.change(error.state);
        // The record follows at once, and says that the run is paused.
        listed = true;
        await log.flush();
        await write('paused', { paused: error });
        return;
      }
      await log.flush();
      if (error instanceof DeclinedError) {
        await saved.drop(id);
      } else if (stopped) {
        await write('stopped');
      } else if (log.changed() || (old && old.status !== 'paused')) {
        await write('failed', { error: error instanceof Error ? error.message : String(error) });
      }
    },
  };
  return res;
}

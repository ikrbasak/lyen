import { newid } from '#src/run/id';
import { BusyError, NotFoundError } from '#src/run/error';
import type { AnswerOptions } from '#src/options';
import type { Row } from '#src/run/record';
import { turnof } from '#src/run/progress';
import type { Tracker } from '#src/run/track';
import { automatic } from '#src/run/topic';
import type { Part } from '#src/talk/box';
import { find } from '#src/tool/exec';
import type { Tags } from '#src/service/trace';
import type { Bag, Unit } from '#src/tool/exec';
import { parse } from '#src/tool/schema';
import { haltkey, request } from '#src/worker/halt';
import { ring } from '#src/worker/hub';
import type { Hub } from '#src/worker/hub';
import { announce, watch } from '#src/worker/watch';

const cfg = { max: 3, delay: 1000, keep: 3_600_000 } as const;

/** The options of `app.queue`, once the types no longer matter. */
export type LooseQueue = {
  readonly id?: string;
  readonly delay?: number;
  readonly retry?: { readonly max: number; readonly delay?: number };
  readonly context?: Bag | undefined;
  readonly keep?: number;
  readonly tags?: Tags | undefined;
};

type Queueing = {
  readonly name: string;
  readonly input: unknown;
  /** The conversation it is for. */
  readonly talk?: Part;
} & LooseQueue;

// The record of a run that waits for a worker.
export function create(call: Queueing): Row {
  const { name, input, id = newid(), context, retry, keep = cfg.keep, tags, talk } = call;
  const from = turnof();
  const retries = { max: cfg.max, delay: cfg.delay, ...retry };
  const job = {
    context,
    tries: 0,
    keep,
    retry: retries,
    ...(tags && { tags }),
    ...(talk && { talk }),
  };
  const rest = { status: 'queued', question: undefined, inbox: [] } as const;
  return { id, name, input, time: Date.now(), job, from, last: from, ...rest };
}

// Checks and saves a run for a worker.
export async function enqueue(
  hub: Hub,
  tools: Readonly<Record<string, Unit>>,
  call: Omit<Queueing, 'talk'>,
): Promise<string> {
  const { name, input, delay = 0 } = call;
  const tool = find(tools, name);
  await parse(tool.input, input, tool.id);
  const row = create(call);
  await hub.jobs.add(row, row.time + delay);
  await ring(hub);
  return row.id;
}

function waits(run: Row | undefined): run is Row {
  return run?.job !== undefined && run.status === 'paused' && !automatic(run.question);
}

// Leaves the answer of a person to a worker.
export async function reply(
  hub: Hub,
  id: string,
  value: unknown,
  { time }: AnswerOptions = {},
): Promise<void> {
  const { saved, jobs } = hub;
  await jobs.hold(id, async () => {
    const run = await saved.peek(id);
    if (!waits(run) || !run.job || (time !== undefined && run.time !== time)) {
      throw new NotFoundError('run', id);
    }
    const job = { ...run.job, tries: 0, answer: { value } };
    await saved.write({ ...run, status: 'queued', until: Date.now(), job });
  });
  await ring(hub);
}

// What came of stopping a run that no process works on. `idle` if it was stopped before.
type Outcome = 'stopped' | 'idle' | 'over';

// Marks a run as stopped, unless it has ended. Returns undefined while a process has it.
async function end({ saved, jobs }: Hub, { id, from }: Row): Promise<Outcome | undefined> {
  try {
    return await jobs.hold(id, async () => {
      const now = await saved.peek(id);
      // One that failed may still get another try, if its process ended before it could say so.
      if (now?.from !== from || (now.status === 'failed' && now.until === undefined)) {
        return 'over';
      }
      if (now.status === 'stopped') {
        return 'idle';
      }
      await saved.write({ ...now, status: 'stopped' });
      return 'stopped';
    });
  } catch (error) {
    if (error instanceof BusyError) {
      return undefined;
    }
    throw error;
  }
}

// Stops a run that is active here, or in a process that can be reached.
async function reached(active: Tracker, id: string): Promise<boolean> {
  try {
    await active.stop(id);
    return true;
  } catch (error) {
    if (error instanceof NotFoundError) {
      return false;
    }
    throw error;
  }
}

// Stops a queued run, whatever has become of the process that had it.
async function stop(hub: Hub, active: Tracker, run: Row): Promise<void> {
  const { store } = hub;
  const { id } = run;
  const first = run.status === 'running' ? undefined : await end(hub, run);
  if (!first) {
    if (await reached(active, id)) {
      return;
    }
    // Whoever has it, or takes it from now on, finds this, also if this process ends.
    await request(store, run);
  }
  const last =
    first ?? (await watch(hub, id, { signal: undefined, look: async () => end(hub, run) }));
  if (last === 'over') {
    await store.delete(haltkey(id));
  }
  if (last === 'over' || first === 'idle') {
    throw new NotFoundError('run', id);
  }
  await announce(hub, id);
}

// `stop` and `drop` that also work on runs no process is working on.
export function control(hub: Hub, active: Tracker): Pick<Tracker, 'stop' | 'drop'> {
  const { store, saved, jobs } = hub;
  const res: Pick<Tracker, 'stop' | 'drop'> = {
    stop: async (id) => {
      const run = await saved.peek(id);
      await (run?.job ? stop(hub, active, run) : active.stop(id));
    },
    drop: async (id) => {
      const run = await saved.peek(id);
      await (run?.job ? jobs.hold(id, async () => active.drop(id)) : active.drop(id));
      if (run?.job) {
        await store.delete(haltkey(id));
      }
      await announce(hub, id);
    },
  };
  return res;
}

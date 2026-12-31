import { newid } from '#src/run/id';
import { NotFoundError } from '#src/run/error';
import type { AnswerOptions } from '#src/options';
import type { Row } from '#src/run/record';
import { turnof } from '#src/run/progress';
import type { Tracker } from '#src/run/track';
import { automatic } from '#src/run/topic';
import type { Part } from '#src/talk/box';
import { find } from '#src/tool/exec';
import type { Bag, Unit } from '#src/tool/exec';
import { parse } from '#src/tool/schema';
import { ring } from '#src/worker/hub';
import type { Hub } from '#src/worker/hub';
import { announce } from '#src/worker/watch';

const cfg = { max: 3, delay: 1000, keep: 3_600_000 } as const;

/** The options of `app.queue`, once their types no longer matter. */
export type LooseQueue = {
  readonly id?: string;
  readonly delay?: number;
  readonly retry?: { readonly max: number; readonly delay?: number };
  readonly context?: Bag | undefined;
  readonly keep?: number;
};

type Queueing = {
  readonly name: string;
  readonly input: unknown;
  /** The conversation it is for. */
  readonly talk?: Part;
} & LooseQueue;

// The record of a run that waits for a worker.
export function create(call: Queueing): Row {
  const { name, input, id = newid(), context, retry, keep = cfg.keep, talk } = call;
  const from = turnof();
  const retries = { max: cfg.max, delay: cfg.delay, ...retry };
  const job = { context, tries: 0, keep, retry: retries, ...(talk && { talk }) };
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

// `stop` and `drop` that also work on runs no process is working on.
export function control(hub: Hub, active: Tracker): Pick<Tracker, 'stop' | 'drop'> {
  const { saved, jobs } = hub;
  const res: Pick<Tracker, 'stop' | 'drop'> = {
    stop: async (id) => {
      const run = await saved.peek(id);
      if (!run?.job || run.status === 'running') {
        await active.stop(id);
        return;
      }
      await jobs.hold(id, async () => {
        const now = await saved.peek(id);
        if (now?.status !== 'queued' && now?.status !== 'paused') {
          throw new NotFoundError('run', id);
        }
        await saved.write({ ...now, status: 'stopped' });
      });
      await announce(hub, id);
    },
    drop: async (id) => {
      const run = await saved.peek(id);
      await (run?.job ? jobs.hold(id, async () => active.drop(id)) : active.drop(id));
      await announce(hub, id);
    },
  };
  return res;
}

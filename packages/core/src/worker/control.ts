import { NotFoundError } from '#src/run/error';
import type { Saved } from '#src/run/record';
import type { Tracker } from '#src/run/track';
import { find } from '#src/tool/exec';
import type { Bag, Unit } from '#src/tool/exec';
import { parse } from '#src/tool/schema';
import { ring } from '#src/worker/hub';
import type { Hub } from '#src/worker/hub';

const cfg = { max: 3, delay: 1000 } as const;

/** The options of `app.queue`, once their types no longer matter. */
export type LooseQueue = {
  readonly id?: string;
  readonly delay?: number;
  readonly retry?: { readonly max: number; readonly delay?: number };
  readonly context?: Bag | undefined;
};

// Checks and saves a run for a worker.
export async function enqueue(
  { jobs }: Pick<Hub, 'jobs'>,
  tools: Readonly<Record<string, Unit>>,
  call: { readonly name: string; readonly input: unknown } & LooseQueue,
): Promise<string> {
  const { name, input, id = crypto.randomUUID(), delay = 0, context, retry } = call;
  const tool = find(tools, name);
  await parse(tool.input, input, tool.id);
  const time = Date.now();
  const job = { context, tries: 0, retry: { ...cfg, ...retry } };
  const rest = { status: 'queued', question: undefined, state: undefined, inbox: [] } as const;
  await jobs.add({ id, name, input, time, job, ...rest }, time + delay);
  return id;
}

function waits(run: Saved | undefined): run is Saved {
  const { question } = run ?? {};
  const naps =
    typeof question === 'object' &&
    question !== null &&
    'type' in question &&
    question.type === 'sleep';
  return run?.job !== undefined && run.status === 'paused' && !naps;
}

// Leaves the answer of a person to a worker.
export async function reply(hub: Hub, id: string, value: unknown): Promise<void> {
  const { saved, jobs } = hub;
  await jobs.hold(id, async () => {
    const run = await saved.read(id);
    if (!waits(run) || !run.job) {
      throw new NotFoundError('run', id);
    }
    const job = { ...run.job, tries: 0, answer: { value } };
    await saved.write({ ...run, status: 'queued', until: Date.now(), job });
  });
  await ring(hub);
}

// `stop` and `drop` that also work on runs no process is working on.
export function control(
  { saved, jobs }: Pick<Hub, 'saved' | 'jobs'>,
  active: Tracker,
): Pick<Tracker, 'stop' | 'drop'> {
  const res: Pick<Tracker, 'stop' | 'drop'> = {
    stop: async (id) => {
      const run = await saved.read(id);
      if (!run?.job || run.status === 'running') {
        await active.stop(id);
        return;
      }
      await jobs.hold(id, async () => {
        const now = await saved.read(id);
        if (now?.status !== 'queued' && now?.status !== 'paused') {
          throw new NotFoundError('run', id);
        }
        await saved.write({ ...now, status: 'stopped' });
      });
    },
    drop: async (id) => {
      const run = await saved.read(id);
      await (run?.job ? jobs.hold(id, async () => active.drop(id)) : active.drop(id));
    },
  };
  return res;
}

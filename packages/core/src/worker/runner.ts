import { StoppedError, ValidationError } from '#src/run/error';
import type { Saved } from '#src/run/record';
import { hopeless } from '#src/tool/exec';
import { tell } from '#src/worker/hub';
import type { Hub, LooseWork } from '#src/worker/hub';
import { announce } from '#src/worker/watch';
import { duekey } from '#src/worker/jobs';
import type { Due } from '#src/worker/jobs';
import { take } from '#src/worker/lease';
import type { Lease } from '#src/worker/lease';

// How long a process that is gone keeps its runs.
const ttl = 30_000;

/** Runs one entry of the queue. Returns when to look again if another worker has it. */
export type Runner = (due: Due) => Promise<number | undefined>;

export function runner(hub: Hub, opts: LooseWork, closing: AbortSignal): Runner {
  const { store, saved, jobs, log } = hub;

  // A wrong answer must not use up the run: it waits for another one.
  async function reject(run: Saved, error: unknown): Promise<boolean> {
    const now = await saved.read(run.id);
    const same = JSON.stringify(now?.state) === JSON.stringify(run.state);
    if (!(error instanceof ValidationError) || !run.job?.answer || !now || !same) {
      return false;
    }
    const job = { ...run.job, answer: undefined };
    await saved.write({ ...now, status: 'paused', question: run.question, until: undefined, job });
    log.warn({ run: run.id, err: error }, 'The answer was invalid, waiting for another');
    return true;
  }

  async function fail(run: Saved, key: string, error: unknown): Promise<void> {
    const { id, name } = run;
    const wrong = await reject(run, error);
    const again = closing.aborted && !(error instanceof StoppedError);
    await jobs.settle(id, key, { retry: !hopeless(error), again });
    const now = await saved.read(id);
    if (!wrong && (!now || now.status === 'failed')) {
      await tell(log, async () => opts.failed?.({ id, name, error }));
    }
  }

  async function perform(run: Saved, key: string, lease: Lease): Promise<void> {
    const { id, name } = run;
    const work = hub.go(run, lease, AbortSignal.any([lease.lost, closing]));
    // Those who follow the run can join from here on.
    void announce(hub, id);
    const [res] = await Promise.allSettled([work]);
    // If another worker took over, it decides from here on.
    if (res.status === 'rejected' && !lease.lost.aborted) {
      await fail(run, key, res.reason);
    } else if (res.status === 'fulfilled' && !lease.lost.aborted) {
      await jobs.settle(id, key, { retry: false });
      await tell(log, async () => opts.done?.({ id, name, data: res.value }));
    }
  }

  async function claimed({ id, key, name }: Due, lease: Lease): Promise<void> {
    const old = await saved.read(id);
    const stale = old?.until === undefined || duekey(id, old.until) !== key;
    if (!old?.job || stale || old.status === 'failed' || old.status === 'stopped') {
      await jobs.settle(id, key, { retry: true });
      return;
    }
    const { job } = old;
    const tries = old.status === 'paused' ? 1 : job.tries + 1;
    if (tries > job.retry.max + 1) {
      const error = new Error(`Run ${id} was cut off ${job.tries} times`);
      await saved.write({ ...old, status: 'failed', until: undefined, error: error.message });
      await jobs.settle(id, key, { retry: false });
      await tell(log, async () => opts.failed?.({ id, name, error }));
      return;
    }
    const run: Saved = { ...old, status: 'running', job: { ...job, tries } };
    await saved.write(run);
    await perform(run, key, lease);
  }

  async function held(due: Due, lease: Lease): Promise<undefined> {
    try {
      await claimed(due, lease);
    } finally {
      await lease.release();
      await announce(hub, due.id);
    }
  }

  return async (due) => {
    const { lease, until } = await take(store, due.id, opts.lease ?? ttl);
    return lease ? held(due, lease) : until;
  };
}

import { StoppedError, ValidationError } from '#src/run/error';
import type { Row, Saved } from '#src/run/record';
import { open } from '#src/talk/mail';
import { enter } from '#src/talk/next';
import { hopeless } from '#src/tool/exec';
import { guard, requested } from '#src/worker/halt';
import { tell } from '#src/worker/hub';
import type { Hub, LooseWork } from '#src/worker/hub';
import { announce } from '#src/worker/watch';
import { duekey } from '#src/worker/jobs';
import type { Due } from '#src/worker/jobs';
import { take } from '#src/worker/lease';
import type { Lease } from '#src/worker/lease';
import type { Gate } from '#src/worker/limit';

/** What became of an entry of the queue. */
export type Ran = {
  /** When to look again, if it could not run. */
  readonly until?: number | undefined;
  /** The limit that it had to wait for, or that has room again. */
  readonly group?: string | undefined;
};

export type Runner = (due: Due) => Promise<Ran>;

// A wrong answer must not use up the run: it waits for another one.
async function reject({ saved, log }: Hub, run: Saved, error: unknown): Promise<boolean> {
  const now = await saved.peek(run.id);
  const same = now?.last === run.last;
  if (!(error instanceof ValidationError) || !run.job?.answer || !now || !same) {
    return false;
  }
  const job = { ...run.job, answer: undefined };
  await saved.write({ ...now, status: 'paused', question: run.question, until: undefined, job });
  log.warn({ run: run.id, err: error }, 'The answer was invalid, waiting for another');
  return true;
}

// A process that was cut off for a while has queued a run that is over.
async function forget({ saved, jobs }: Hub, id: string, key: string): Promise<void> {
  await saved.drop(id);
  await jobs.settle(id, key, { retry: false });
}

// A run that takes its process down each time must not go on forever.
async function abandon({ saved, jobs }: Hub, { id, key }: Due, run: Row): Promise<Error> {
  const error = new Error(`Run ${id} was cut off ${run.job?.tries} times`);
  await saved.write({ ...run, status: 'failed', until: undefined, error: error.message });
  await jobs.settle(id, key, { retry: false });
  return error;
}

// Reads a run to work on. One that had to stop, but whose process did not do it, is stopped now.
async function read({ store, saved }: Hub, { id, key }: Due): Promise<Saved | undefined> {
  const run = await saved.read(id);
  const begun = run?.job !== undefined && run.job.tries > 0 && run.status !== 'stopped';
  if (begun && (await requested(store, run))) {
    await saved.write({ ...run, status: 'stopped' });
    return undefined;
  }
  const stale = run?.until === undefined || duekey(id, run.until) !== key;
  return stale || run.status === 'failed' || run.status === 'stopped' ? undefined : run;
}

type Why = {
  readonly key: string;
  readonly error: unknown;
  /** Whether a message has interrupted it. */
  readonly cut: boolean;
};

type Opts = LooseWork & { readonly ttl: number; readonly gate: Gate };

export function runner(hub: Hub, { ttl, gate, done, failed }: Opts, closing: AbortSignal): Runner {
  const { store, saved, jobs, log } = hub;

  async function fail(run: Saved, { key, error, cut }: Why): Promise<void> {
    const { id, name } = run;
    const wrong = await reject(hub, run, error);
    const again = (closing.aborted || cut) && !(error instanceof StoppedError);
    await jobs.settle(id, key, { retry: !hopeless(error), again, thread: run.job?.talk?.thread });
    const now = await saved.peek(id);
    if (!wrong && (!now || now.status === 'failed')) {
      await tell(log, async () => failed?.({ id, name, error }));
    }
  }

  async function perform({ id, name, key }: Due, run: Saved, lease: Lease): Promise<void> {
    if (!(await enter(store, run))) {
      await forget(hub, id, key);
      return;
    }
    await saved.write(run);
    const post = open(hub, run.job, lease);
    const { signal, close } = guard(store, run, { ttl, ends: [lease.lost, closing, post?.cut] });
    const work = hub.go(run, { lease, signal, mail: post?.mail });
    // Those who follow the run can join from here on.
    void announce(hub, id);
    const [res] = await Promise.allSettled([work]);
    close();
    post?.close();
    // If another worker took over, it decides from here on.
    if (res.status === 'rejected' && !lease.lost.aborted) {
      await fail(run, { key, error: res.reason, cut: post?.cut.aborted === true });
    } else if (res.status === 'fulfilled' && !lease.lost.aborted) {
      await jobs.settle(id, key, { retry: false, thread: run.job?.talk?.thread });
      await tell(log, async () => done?.({ id, name, data: res.value }));
    }
  }

  async function claimed(due: Due, lease: Lease): Promise<Ran> {
    const { id, key } = due;
    const old = await read(hub, due);
    if (!old?.job) {
      await jobs.settle(id, key, { retry: true, thread: due.thread });
      return {};
    }
    const { job } = old;
    const tries = old.status === 'paused' ? 1 : job.tries + 1;
    if (tries > job.retry.max + 1) {
      const error = await abandon(hub, due, old);
      await tell(log, async () => failed?.({ id, name: due.name, error }));
      return {};
    }
    const { group, until, leave } = await gate.enter(old);
    if (until !== undefined) {
      return { group, until };
    }
    try {
      await perform(due, { ...old, status: 'running', job: { ...job, tries } }, lease);
    } finally {
      await leave();
    }
    return { group };
  }

  return async (due) => {
    const { lease, until } = await take(store, due.id, ttl);
    if (!lease) {
      return { until };
    }
    let ran: Ran = {};
    try {
      ran = await claimed(due, lease);
      return ran;
    } finally {
      await lease.release();
      if (ran.until === undefined) {
        await announce(hub, due.id);
      }
    }
  };
}

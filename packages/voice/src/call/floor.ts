import { SuspendedError } from '@lyen/core';
import { createMouth } from '#src/call/mouth';
import { follow, leave } from '#src/call/run';
import type { Run } from '#src/call/run';
import type { Stage } from '#src/call/stage';
import type { CallOptions, Turn } from '#src/call/types';
import type { LiveSession } from '#src/live';
import type { Answer, Running } from '#src/source';

type Job = {
  readonly start: (turn: Turn, text: string) => Running<Answer>;
  /** What the person said, if they started it. */
  readonly text?: string;
  readonly run?: string | undefined;
};

type Now = {
  run?: Run | undefined;
  /** Runs that are being stopped. Each gives what has to be asked again. */
  left: Promise<string>[];
  /** Resolves when the last job has begun. */
  begun: Promise<void>;
  closed: boolean;
};

/** Sees to it that only one run answers at a time. */
export type Floor = {
  /** Stops the active run, and begins another one once the conversation is saved. */
  readonly next: (job: Job) => Promise<void>;
  /** Stops the active run and its sound. */
  readonly stop: () => void;
  /** Lets sound out that had to wait for the person. */
  readonly flush: () => void;
  /** Stops for good. Resolves once the conversation is saved. */
  readonly close: () => Promise<void>;
};

export type FloorOptions = {
  readonly live: CallOptions['live'];
  readonly thread: CallOptions['thread'] | undefined;
  readonly session: LiveSession;
  readonly stage: Stage;
  /** Whether the person is silent. */
  readonly quiet: () => boolean;
};

async function watch(run: Run, stage: Stage): Promise<void> {
  const end = await follow(run);
  if (end?.error instanceof SuspendedError) {
    const { id, question } = end.error;
    stage.tell({ type: 'paused', run: id, question });
  } else if (end) {
    stage.tell({ type: 'failed', error: end.error });
  }
}

/**
 * Makes what runs the agent in a call.
 *
 * @param opts - The session, the conversation and the way out.
 * @returns The floor.
 */
export function createFloor(opts: FloorOptions): Floor {
  const { live, thread, session, stage, quiet } = opts;
  const now: Now = { left: [], begun: Promise.resolve(), closed: false };

  async function ended(run: Run): Promise<string> {
    try {
      return await leave(run);
    } catch (error) {
      stage.tell({ type: 'failed', error });
      return '';
    }
  }
  function stop(): void {
    const { run } = now;
    const loud = stage.loud();
    if (run && (loud || !run.over)) {
      now.run = undefined;
      now.left.push(ended(run));
    }
    if (loud) {
      stage.hush();
    }
  }
  function launch({ start, run: id }: Job, text: string): void {
    const halt = new AbortController();
    const mouth = createMouth({
      id: live.id,
      session,
      open: () => quiet() && !halt.signal.aborted,
      give: stage.give,
    });
    try {
      const from = start({ voice: mouth.model, signal: halt.signal }, text);
      const own = thread && { ...thread, ...(id !== undefined && { run: id }) };
      now.run = { from, halt, mouth, text, thread: own, over: false };
      void watch(now.run, stage);
    } catch (error) {
      stage.tell({ type: 'failed', error });
    }
  }
  // The conversation must be saved before the next run reads it.
  async function begin(job: Job, before: Promise<void>): Promise<void> {
    await before;
    stop();
    const old = await Promise.all(now.left);
    if (now.closed) {
      return;
    }
    if (job.text === undefined) {
      launch(job, '');
    } else {
      now.left = [];
      launch(job, [...old, job.text].filter((text) => text !== '').join(' '));
    }
  }
  async function next(job: Job): Promise<void> {
    stop();
    now.begun = begin(job, now.begun);
    return now.begun;
  }
  const floor: Floor = {
    next,
    stop,
    flush: () => {
      now.run?.mouth.flush();
    },
    close: async () => {
      now.closed = true;
      stop();
      await Promise.all(now.left);
    },
  };
  return floor;
}

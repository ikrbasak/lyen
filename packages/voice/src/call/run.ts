import { CutError } from '@lyen/core';
import type { Mouth } from '#src/call/mouth';
import type { Thread } from '#src/keep';
import { cut } from '#src/keep';
import { isstream } from '#src/source';
import type { Answer, Running } from '#src/source';

const cfg = { last: 5 } as const;

/** A run that answers in a call. */
export type Run = {
  readonly from: Running<Answer>;
  readonly halt: AbortController;
  readonly mouth: Mouth;
  /** What the person said to it. */
  readonly text: string;
  readonly thread: Thread | undefined;
  /** Whether it is over. Its sound can still be playing. */
  over: boolean;
};

/**
 * Waits for a run, and lets its sound through as its text comes.
 *
 * @param run - The run.
 * @returns Why it failed, if it did. Nothing if it was stopped.
 */
export async function follow(run: Run): Promise<{ readonly error: unknown } | undefined> {
  const { from, halt, mouth } = run;
  const stream = isstream(from);
  const result = stream ? from.result : from;
  void Promise.allSettled([result]);
  try {
    if (stream) {
      for await (const event of from) {
        mouth.pass(event);
      }
    }
    const { text } = await result;
    if (!stream) {
      mouth.whole(text);
    }
    return undefined;
  } catch (error) {
    return halt.signal.aborted ? undefined : { error };
  } finally {
    run.over = true;
  }
}

// Whether what the person said is in the conversation.
async function kept({ from, thread }: Run): Promise<boolean> {
  const id = isstream(from) ? from.id : thread?.run;
  if (!thread || id === undefined) {
    return false;
  }
  const turns = await thread.memory.threads.turns(thread.id, { last: cfg.last });
  return turns.some(({ run }) => run === id);
}

/**
 * Ends a run because the person wants something else.
 *
 * @param run - The run.
 * @returns What the person said to it, if nothing of that is left: they spoke again too soon.
 */
export async function leave(run: Run): Promise<string> {
  const { from, halt, mouth, text, thread, over } = run;
  const heard = mouth.heard();
  await cut(from, halt, heard, thread);
  const [end] = await Promise.allSettled([isstream(from) ? from.result : from]);
  const stopped = !over && end.status === 'rejected' && end.reason instanceof CutError;
  return stopped && heard === '' && !(await kept(run)) ? text : '';
}

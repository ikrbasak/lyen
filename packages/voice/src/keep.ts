import { CutError, NotFoundError } from '@lyen/core';
import type { Message, Threads } from '@lyen/core';
import { isstream } from '#src/source';
import type { Answer, Running } from '#src/source';

const cfg = { last: 5 } as const;

/** The conversation that an answer belongs to. */
export type Thread = {
  /** The memory of the agent. */
  readonly memory: { readonly threads: Pick<Threads, 'cut' | 'turns'> };
  readonly id: string;
  /** The id of the run. Only needed for a promise, because a stream knows it. */
  readonly run?: string;
};

function textof(messages: readonly Message[]): string {
  return messages
    .flatMap(({ role, content }) => (role === 'assistant' ? content : []))
    .map((block) => (block.type === 'text' ? block.text : ''))
    .join('');
}

// A promise only tells the last answer. What was said before a pause was told then.
async function before({ memory, id }: Thread, run: string): Promise<string> {
  const turns = await memory.threads.turns(id, { last: cfg.last });
  const messages = turns.findLast((turn) => turn.run === run)?.messages ?? [];
  return textof(messages.slice(0, -1));
}

/**
 * Ends a run because the person does not want the rest, and leaves in the conversation only what
 * they got. Resolves once that is saved.
 *
 * @param run - The run, which may be over.
 * @param stop - Aborts it.
 * @param text - What the person got.
 * @param thread - The conversation, if the agent has a memory.
 */
export async function cut(
  run: Running<Answer>,
  stop: AbortController,
  text: string,
  thread?: Thread,
): Promise<void> {
  // A run that is still active does it itself, because the messages are not saved yet.
  stop.abort(new CutError(text));
  const stream = isstream(run);
  const [end] = await Promise.allSettled([stream ? run.result : run]);
  const id = stream ? run.id : thread?.run;
  if (end.status === 'rejected' || !thread || id === undefined) {
    return;
  }
  const old = stream ? '' : await before(thread, id);
  try {
    await thread.memory.threads.cut(thread.id, { run: id, text: old + text });
  } catch (error) {
    // Someone has deleted the conversation, or it was never kept.
    if (!(error instanceof NotFoundError)) {
      throw error;
    }
  }
}

import { callsof } from '#src/agent/calls';
import { judged, lasting } from '#src/agent/goal';
import { giveup } from '#src/agent/heard';
import { owed } from '#src/agent/hosted';
import type { Job, Reply, State } from '#src/agent/job';
import type { Message } from '#src/agent/message';
import { answer } from '#src/agent/reply';
import { trim } from '#src/memory/trim';
import { CutError } from '#src/run/cut';

// Whether the model has nothing more to do or to say.
export function silent({ hosted }: Job, state: State): boolean {
  return state.messages.at(-1)?.role === 'assistant' && !owed(hosted, state);
}

// Ends the run with an answer, unless there is something left to do.
export async function finish(job: Job, state: State): Promise<Reply<unknown> | State> {
  const tried = await answer(job, state);
  const res = 'data' in tried ? await judged(job, state, tried) : tried;
  if ('data' in res) {
    const messages = [...job.messages, ...lasting(res.messages)];
    await job.keep?.({ time: state.time, messages });
  }
  return res;
}

/**
 * Keeps the turn of a run that was stopped because the person did not want the rest of the answer.
 *
 * @param job - The agent's settings and the run it is part of.
 * @param state - How far the agent is.
 * @param old - How many messages there were when it went on. What they say was told before.
 */
export async function leave(job: Job, state: State, old: number): Promise<void> {
  const { scope, keep } = job;
  const why: unknown = scope.signal.reason;
  // Another agent or a workflow may use the text of this one for something else.
  if (!keep || !(why instanceof CutError) || scope.path.length !== 1) {
    return;
  }
  const calls = callsof(state.messages);
  const { messages } = calls.length > 0 ? giveup(job, state, calls) : state;
  const { messages: fresh, rest } = trim(messages.slice(old), why.text);
  const kept = [...messages.slice(0, old), ...fresh];
  const last: readonly Message[] =
    rest === '' ? [] : [{ role: 'assistant', content: [{ type: 'text', text: rest }] }];
  const input = state.input ?? job.messages;
  await keep({ time: state.time, messages: [...input, ...lasting(kept), ...last] });
}

import { judged, lasting } from '#src/agent/goal';
import { owed } from '#src/agent/hosted';
import type { Job, Reply, State } from '#src/agent/job';
import { answer } from '#src/agent/reply';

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

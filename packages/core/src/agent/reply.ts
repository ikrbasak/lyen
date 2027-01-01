import { lasting } from '#src/agent/goal';
import { filesof, sourcesof } from '#src/agent/hosted';
import type { Job, Reply, State } from '#src/agent/job';
import { textof } from '#src/agent/message';
import type { Message } from '#src/agent/message';
import { ValidationError } from '#src/run/error';
import { item } from '#src/run/item';
import { parse } from '#src/tool/schema';

function decode(id: string, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new ValidationError(id, [{ message: 'The answer is not valid JSON' }]);
  }
}

async function read(job: Job, text: string): Promise<unknown> {
  if (!job.output) {
    return text;
  }
  return parse(job.output, decode(job.id, text), job.id);
}

/**
 * Adds messages to a run.
 *
 * @param state - How far the agent is.
 * @param messages - What to add.
 * @returns The new state.
 */
export function append(state: State, messages: readonly Message[]): State {
  const { calls: _calls, ...rest } = state;
  return { ...rest, messages: [...rest.messages, ...messages.map((message) => item(message))] };
}

/**
 * Makes the reply from the last message.
 *
 * @param job - The agent's settings and the run it is part of.
 * @param state - How far the agent is.
 * @returns The reply, or the state to go on from if the answer does not fit.
 */
export async function answer(job: Job, state: State): Promise<Reply<unknown> | State> {
  const { messages, usage, steps, reason: why } = state;
  const text = messages
    .slice(-1)
    .map((message) => textof(message))
    .join('');
  try {
    const data = await read(job, text);
    const sources = sourcesof(messages);
    // A picture that the judge refused is no answer, but what was found before still counts.
    const files = filesof(lasting(messages));
    return { data, text, messages, sources, files, usage, steps, reason: why };
  } catch (error) {
    if (!(error instanceof ValidationError) || why === 'length') {
      throw error;
    }
    // It would only be filtered again.
    if (why === 'filter') {
      throw new Error('The provider of the model filtered the answer', { cause: error });
    }
    // Telling the model what is wrong usually fixes it in one more step.
    const content = `${error.message}. Answer again with only valid JSON.`;
    return append(state, [{ role: 'user', content }]);
  }
}

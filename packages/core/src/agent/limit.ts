import type { Job, State } from '#src/agent/job';
import { LimitError } from '#src/run/error';

function over({ id, limit }: Job, state: State, step: boolean): LimitError | undefined {
  const { steps, usage, spent = { steps: 0, tokens: 0 } } = state;
  if (step && steps - spent.steps >= limit.steps) {
    return new LimitError(id, 'steps', limit.steps);
  }
  if (usage.input + usage.output - spent.tokens >= limit.tokens) {
    return new LimitError(id, 'tokens', limit.tokens);
  }
  return undefined;
}

/**
 * Rejects if the agent may not ask a model again. Going on after that gives it
 * a new allowance.
 *
 * @param job - The agent's settings and the run it is part of.
 * @param state - How far the agent is.
 * @param step - Whether this is a step of the agent, and not of its judge.
 */
export async function within(job: Job, state: State, step = true): Promise<void> {
  const error = over(job, state, step);
  if (error) {
    const { steps, usage } = state;
    const spent = { steps, tokens: usage.input + usage.output };
    await job.scope.save?.({ ...state, spent });
    throw error;
  }
}

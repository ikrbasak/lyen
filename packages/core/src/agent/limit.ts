import type { Job, State } from '#src/agent/job';
import type { Usage } from '#src/agent/model';
import { add } from '#src/agent/step';
import { LimitError } from '#src/run/error';

function over({ id, limit }: Job, state: State, step: boolean): LimitError | undefined {
  const { steps, usage, spent = { steps: 0, tokens: 0, cost: 0 } } = state;
  if (step && steps - spent.steps >= limit.steps) {
    return new LimitError(id, 'steps', limit.steps);
  }
  if (usage.input + usage.output - spent.tokens >= limit.tokens) {
    return new LimitError(id, 'tokens', limit.tokens);
  }
  if ((usage.cost ?? 0) - (spent.cost ?? 0) >= limit.cost) {
    return new LimitError(id, 'cost', limit.cost);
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
    const spent = { steps, tokens: usage.input + usage.output, cost: usage.cost ?? 0 };
    await job.scope.save?.({ ...state, spent });
    throw error;
  }
}

/**
 * Adds what a call used. Rejects a call without a price if the cost is limited,
 * because the limit would never be reached.
 *
 * @param job - The agent's settings and the run it is part of.
 * @param total - What was used before.
 * @param usage - What the call used.
 * @returns The new total.
 */
export function spend(job: Job, total: Usage, usage: Usage): Usage {
  const { id, limit } = job;
  const free = usage.input + usage.output === 0;
  if (limit.cost !== Infinity && usage.cost === undefined && !free) {
    throw new Error(
      `Agent "${id}" has a \`limit.cost\`, but a model has no price. Wrap it in \`priced\``,
    );
  }
  return add(total, usage);
}

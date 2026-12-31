import { isstate } from '#src/agent/crew';
import type { Job, State } from '#src/agent/job';
import { nothing } from '#src/agent/step';
import { item } from '#src/run/item';

/**
 * Finds where a run stands: where it stopped, or at the start with a checked
 * input.
 *
 * @param job - The agent's settings and the run it is part of.
 * @returns The state to go on from.
 */
export async function begin(job: Job): Promise<State> {
  const { scope, guards, messages, made } = job;
  if (isstate(scope.state)) {
    return made ? { ...scope.state, made } : scope.state;
  }
  const empty: State = {
    // Finer than `Date.now`, so that runs that follow at once keep their order.
    time: performance.timeOrigin + performance.now(),
    messages: [],
    usage: nothing,
    steps: 0,
    reason: 'other',
    ...(made && { made }),
  };
  if (!guards.has('input')) {
    // A crash must not undo what was chosen for this run.
    await (made && scope.save?.(empty));
    return empty;
  }
  const input = await guards.input(messages);
  const state: State = { ...empty, input: input.map((message) => item(message)) };
  await scope.save?.(state);
  return state;
}

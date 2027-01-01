import { begin } from '#src/agent/begin';
import { callsof, runaside, runcalls } from '#src/agent/calls';
import { checked, write } from '#src/agent/checked';
import { compacted } from '#src/agent/compact';
import { hire } from '#src/agent/crew';
import type { Crew } from '#src/agent/crew';
import { finish, leave, silent } from '#src/agent/finish';
import { hear } from '#src/agent/heard';
import type { Job, Reply, State } from '#src/agent/job';
import { spend, within } from '#src/agent/limit';
import { append } from '#src/agent/reply';
import { request } from '#src/agent/request';

// One question to the model, and its answer added to the messages.
async function think(job: Job, old: State): Promise<State> {
  const { scope } = job;
  scope.signal.throwIfAborted();
  await within(job, old);
  const plan = (await job.plan?.(old)) ?? {};
  const models = plan.model ? [plan.model] : job.models;
  // A plan that chooses the messages has to make them fit.
  const fit = plan.messages
    ? undefined
    : job.press?.fit(old, (at) => request(job, at, plan), scope);
  const { step, check } = await write(job, models, request(job, old, plan), fit?.again);
  const state = fit?.state() ?? old;
  const next: State = {
    ...state,
    usage: spend(job, state.usage, step.usage),
    steps: state.steps + 1,
    reason: step.reason,
  };
  return check
    ? checked(job, next, check)
    : append(next, [{ role: 'assistant', content: step.blocks }]);
}

type Now = { state: State };

async function work(first: Job, crew: Crew, now: Now): Promise<Reply<unknown>> {
  const { scope } = first;
  let { state } = now;
  let job = first;
  for (;;) {
    const before = state;
    const busy = callsof(state.messages).length > 0;
    const read = await hear(job, state, busy);
    if (busy || read !== state) {
      state = read === state ? append(state, [await crew.hold(runcalls(job, state, crew))]) : read;
      // The answer belongs to the call that was paused, and to no later one.
      job = { ...first, scope: { ...scope, answer: undefined } };
    } else if (crew.ready()) {
      state = append(state, [crew.take()]);
    } else if (job.press?.ready() === true) {
      state = job.press.take(state);
    } else if (silent(job, state)) {
      const res = (await crew.wait()) ? state : await finish(job, state);
      if ('data' in res) {
        return res;
      }
      state = res;
    } else {
      state = await think(job, state);
    }
    if (state !== before) {
      now.state = state;
      await scope.save?.(state);
    }
  }
}

/**
 * Asks the model and runs the tools it calls, until it gives its answer. What
 * comes next depends only on the last message, so a run can continue from any
 * saved state.
 *
 * @param first - The agent's settings and the run it is part of.
 * @returns The answer.
 */
export async function loop(first: Job): Promise<Reply<unknown>> {
  const { tasks, ...state } = await begin(first);
  const job = compacted({ ...first, messages: state.input ?? first.messages }, state);
  const crew = hire(first.scope, tasks ? { ...state, tasks } : state, async (call, scope) =>
    runaside(job, call, scope),
  );
  const now: Now = { state };
  try {
    return await work({ ...job, scope: crew.scope }, crew, now);
  } catch (error) {
    await leave(job, now.state, state.messages.length);
    throw error;
  } finally {
    job.press?.close();
    await crew.close();
  }
}

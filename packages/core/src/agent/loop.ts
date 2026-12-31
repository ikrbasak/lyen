import { callsof, runaside, runcalls } from '#src/agent/calls';
import { hire, isstate } from '#src/agent/crew';
import type { Crew } from '#src/agent/crew';
import { owed, teller } from '#src/agent/hosted';
import { hide, permit } from '#src/agent/hidden';
import { judged, lasting } from '#src/agent/goal';
import type { Job, Plan, Reply, State } from '#src/agent/job';
import { spend, within } from '#src/agent/limit';
import type { Message } from '#src/agent/message';
import type { ModelRequest } from '#src/agent/model';
import { answer, append } from '#src/agent/reply';
import { ask, nothing } from '#src/agent/step';
import { item } from '#src/run/item';
import type { Scope } from '#src/run/scope';
import { json } from '#src/tool/schema';

function request(job: Job, state: State, plan: Plan): ModelRequest {
  const { tools, choice = 'auto', settings, messages } = plan;
  const system = job.system
    .filter((content) => content !== '')
    .map((content): Message => ({ role: 'system', content }));
  const talk = [...job.history, ...job.messages, ...state.messages];
  const hidden = hide(job, talk);
  permit(job, hidden, choice);
  const shown = job.specs.filter(({ name }) => !hidden.has(name));
  const hosted = job.hosted.filter(({ name }) => tools?.includes(name) ?? true);
  return {
    messages: messages ?? [...system, ...talk],
    tools: tools ? shown.filter(({ name }) => tools.includes(name)) : shown,
    ...(hosted.length > 0 && { hosted }),
    choice,
    format: job.output && json(job.output),
    settings: { ...job.settings, ...settings },
    signal: job.scope.signal,
  };
}

// One question to the model, and its answer added to the messages.
async function think(job: Job, state: State): Promise<State> {
  const { scope } = job;
  scope.signal.throwIfAborted();
  await within(job, state);
  const plan = (await job.plan?.(state)) ?? {};
  const models = plan.model ? [plan.model] : job.models;
  // Guards must see a text before anyone else does, so it is not streamed.
  const held = job.guards.has('output') || (job.hosted.length > 0 && job.guards.has('result'));
  const own: Scope = held ? { ...scope, emit: undefined } : scope;
  const step = await ask(models, request(job, state, plan), own);
  const content = held ? await job.guards.output(step.blocks) : step.blocks;
  if (held) {
    const { tell, close } = teller(scope, job.hosted);
    for (const block of content.filter(({ type }) => type !== 'reasoning')) {
      tell(block);
    }
    close(content);
  }
  return {
    ...append(state, [{ role: 'assistant', content }]),
    usage: spend(job, state.usage, step.usage),
    steps: state.steps + 1,
    reason: step.reason,
  };
}

// Where the run stands: where it stopped, or at the start with a checked input.
async function begin({ scope, guards, messages, made }: Job): Promise<State> {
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

// Ends the run with an answer, unless there is something left to do.
async function finish(job: Job, state: State): Promise<Reply<unknown> | State> {
  const tried = await answer(job, state);
  const res = 'data' in tried ? await judged(job, state, tried) : tried;
  if ('data' in res) {
    const messages = [...job.messages, ...lasting(res.messages)];
    await job.keep?.({ time: state.time, messages });
  }
  return res;
}

async function work(first: Job, crew: Crew, start: State): Promise<Reply<unknown>> {
  const { scope } = first;
  let state = start;
  let job = first;
  for (;;) {
    const before = state;
    const busy = callsof(state.messages).length > 0;
    const notes = busy ? [] : (scope.inbox?.() ?? []);
    if (busy) {
      state = append(state, [await crew.hold(runcalls(job, state, crew))]);
      // The answer belongs to the call that was paused, and to no later one.
      job = { ...first, scope: { ...scope, answer: undefined } };
    } else if (notes.length > 0) {
      state = append(state, await job.guards.input(notes));
    } else if (crew.ready()) {
      state = append(state, [crew.take()]);
    } else if (state.messages.at(-1)?.role === 'assistant' && !owed(job.hosted, state)) {
      const res = (await crew.wait()) ? state : await finish(job, state);
      if ('data' in res) {
        return res;
      }
      state = res;
    } else {
      state = await think(job, state);
    }
    if (state !== before) {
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
  const job: Job = { ...first, messages: state.input ?? first.messages };
  const crew = hire(first.scope, tasks ? { ...state, tasks } : state, async (call, scope) =>
    runaside(job, call, scope),
  );
  try {
    return await work({ ...job, scope: crew.scope }, crew, state);
  } finally {
    await crew.close();
  }
}

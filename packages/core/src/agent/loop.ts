import { callsof, runaside, runcalls } from '#src/agent/calls';
import { hire, isstate } from '#src/agent/crew';
import type { Crew } from '#src/agent/crew';
import { hide, permit } from '#src/agent/hidden';
import { judged, lasting } from '#src/agent/goal';
import type { Job, Plan, Reply, State } from '#src/agent/job';
import { spend, within } from '#src/agent/limit';
import type { Message } from '#src/agent/message';
import { textof } from '#src/agent/message';
import type { ModelRequest } from '#src/agent/model';
import { ask, nothing } from '#src/agent/step';
import { ValidationError } from '#src/run/error';
import { item } from '#src/run/item';
import type { Scope } from '#src/run/scope';
import { json, parse } from '#src/tool/schema';

function request(job: Job, state: State, plan: Plan): ModelRequest {
  const { tools, choice = 'auto', settings, messages } = plan;
  const system = job.system
    .filter((content) => content !== '')
    .map((content): Message => ({ role: 'system', content }));
  const talk = [...job.history, ...job.messages, ...state.messages];
  const hidden = hide(job, talk);
  permit(job, hidden, choice);
  const shown = job.specs.filter(({ name }) => !hidden.has(name));
  return {
    messages: messages ?? [...system, ...talk],
    tools: tools ? shown.filter(({ name }) => tools.includes(name)) : shown,
    choice,
    format: job.output && json(job.output),
    settings: { ...job.settings, ...settings },
    signal: job.scope.signal,
  };
}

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

function append({ calls: _calls, ...state }: State, messages: readonly Message[]): State {
  return { ...state, messages: [...state.messages, ...messages.map((message) => item(message))] };
}

// One question to the model, and its answer added to the messages.
async function think(job: Job, state: State): Promise<State> {
  const { scope } = job;
  scope.signal.throwIfAborted();
  await within(job, state);
  const plan = (await job.plan?.(state)) ?? {};
  const models = plan.model ? [plan.model] : job.models;
  // Guards must see a text before anyone else does, so it is not streamed.
  const held = job.guards.has('output');
  const own: Scope = held ? { ...scope, emit: undefined } : scope;
  const step = await ask(models, request(job, state, plan), own);
  const content = held ? await job.guards.output(step.blocks) : step.blocks;
  const message = crypto.randomUUID();
  for (const block of held ? content : []) {
    if (block.type === 'text' && block.text !== '') {
      scope.emit?.({ type: 'text', text: block.text, message, path: scope.path });
    }
  }
  return {
    ...append(state, [{ role: 'assistant', content }]),
    usage: spend(job, state.usage, step.usage),
    steps: state.steps + 1,
    reason: step.reason,
  };
}

async function answer(job: Job, state: State): Promise<Reply<unknown> | State> {
  const { messages, usage, steps, reason: why } = state;
  const text = messages
    .slice(-1)
    .map((message) => textof(message))
    .join('');
  try {
    return { data: await read(job, text), text, messages, usage, steps, reason: why };
  } catch (error) {
    if (!(error instanceof ValidationError) || why === 'length') {
      throw error;
    }
    // Telling the model what is wrong usually fixes it in one more step.
    const content = `${error.message}. Answer again with only valid JSON.`;
    return append(state, [{ role: 'user', content }]);
  }
}

// Where the run stands: where it stopped, or at the start with a checked input.
async function begin({ scope, guards, messages }: Job): Promise<State> {
  if (isstate(scope.state)) {
    return scope.state;
  }
  const empty: State = {
    // Finer than `Date.now`, so that runs that follow at once keep their order.
    time: performance.timeOrigin + performance.now(),
    messages: [],
    usage: nothing,
    steps: 0,
    reason: 'other',
  };
  if (!guards.has('input')) {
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
    } else if (state.messages.at(-1)?.role === 'assistant') {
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

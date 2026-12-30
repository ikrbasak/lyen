import type { CallBlock, Message, ResultBlock } from '#src/agent/message';
import { textof } from '#src/agent/message';
import type {
  Choice,
  Model,
  ModelRequest,
  Reason,
  Settings,
  ToolSpec,
  Usage,
} from '#src/agent/model';
import { locked } from '#src/agent/skill';
import type { Skills } from '#src/agent/skill';
import { add, ask, nothing } from '#src/agent/step';
import { LimitError, SuspendedError, ValidationError } from '#src/run/error';
import { many } from '#src/run/many';
import { nest } from '#src/run/nest';
import type { Scope } from '#src/run/scope';
import { exec, find } from '#src/tool/exec';
import type { Bag, Unit } from '#src/tool/exec';
import { json, parse } from '#src/tool/schema';
import type { Schema } from '#src/tool/schema';

/** What an agent returns. */
export interface Reply<TData> {
  /** The answer: the structured output if the agent has an `output` schema, or the text. */
  readonly data: TData;
  readonly text: string;
  /** The messages this run added. */
  readonly messages: readonly Message[];
  readonly usage: Usage;
  /** How many times the model was asked. */
  readonly steps: number;
  readonly reason: Reason;
}

/** What a step may change before the model is asked. */
export interface Plan {
  readonly messages?: readonly Message[];
  readonly model?: Model;
  /** The keys of the tools to offer. */
  readonly tools?: readonly string[];
  readonly choice?: Choice;
  readonly settings?: Settings;
}

export interface Job {
  readonly id: string;
  readonly models: readonly Model[];
  readonly system: string;
  readonly messages: readonly Message[];
  readonly tools: Readonly<Record<string, Unit>>;
  readonly skills: Skills<Bag>;
  readonly specs: readonly ToolSpec[];
  readonly output: Schema | undefined;
  readonly settings: Settings;
  readonly limit: { readonly steps: number; readonly tokens: number };
  readonly plan: ((at: Progress) => Promise<Plan> | Plan) | undefined;
  readonly deps: Bag;
  readonly scope: Scope;
}

/** How far a run is. */
export interface Progress {
  /** The number of finished steps. */
  readonly steps: number;
  readonly messages: readonly Message[];
  readonly usage: Usage;
}

interface State extends Progress {
  /** Why the model stopped last. */
  readonly reason: Reason;
  /** Progress of the tool calls of the current step. */
  readonly calls?: unknown;
  /** What was used before a limit was reached. Continuing the run gives it a new allowance. */
  readonly spent?: { readonly steps: number; readonly tokens: number };
}

function isstate(value: unknown): value is State {
  return typeof value === 'object' && value !== null && 'messages' in value && 'usage' in value;
}

function isresult(value: unknown): value is ResultBlock {
  return typeof value === 'object' && value !== null && 'failed' in value;
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function show(tool: Unit, data: unknown): unknown {
  return tool.show ? tool.show(data) : (data ?? 'Done');
}

async function runcall(
  { job, hidden }: { job: Job; hidden: ReadonlyMap<string, string> },
  call: CallBlock,
  scope: Scope,
): Promise<ResultBlock> {
  const { id, name, input } = call;
  try {
    const skill = hidden.get(name);
    if (skill !== undefined) {
      throw new Error(`Load the skill "${skill}" before you use "${name}"`);
    }
    const tool = find(job.tools, name);
    const data = await exec({ name, tool, deps: job.deps, input, scope });
    return { type: 'result', id, name, data: show(tool, data), failed: false };
  } catch (error) {
    if (error instanceof SuspendedError || job.scope.signal.aborted) {
      throw error;
    }
    // The model sees the error, so that it can correct itself.
    return { type: 'result', id, name, data: reason(error), failed: true };
  }
}

// Runs the calls of one step at the same time.
async function runcalls(job: Job, state: State, calls: readonly CallBlock[]): Promise<Message> {
  const hidden = locked(job.skills, [...job.messages, ...state.messages]);
  const saved = state.calls === undefined ? undefined : { state: state.calls };
  const results = await nest(
    job.scope,
    saved,
    (inner): State => ({ ...state, calls: inner }),
    async (scope) =>
      many({ ...scope, inbox: undefined }, { count: calls.length }, async (at, own) => {
        const call = calls[at];
        return call && runcall({ job, hidden }, call, own);
      }),
  );
  return { role: 'tool', content: results.filter((result) => isresult(result)) };
}

function callsof(messages: readonly Message[]): readonly CallBlock[] {
  const message = messages.at(-1);
  if (message?.role !== 'assistant') {
    return [];
  }
  return message.content.filter((block) => block.type === 'call');
}

function request(job: Job, state: State, plan: Plan): ModelRequest {
  const { tools, choice = 'auto', settings, messages } = plan;
  const system: Message[] = job.system === '' ? [] : [{ role: 'system', content: job.system }];
  const hidden = locked(job.skills, [...job.messages, ...state.messages]);
  const shown = job.specs.filter(({ name }) => !hidden.has(name));
  return {
    messages: messages ?? [...system, ...job.messages, ...state.messages],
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

function over({ id, limit }: Job, state: State): LimitError | undefined {
  const { steps, usage, spent = { steps: 0, tokens: 0 } } = state;
  if (steps - spent.steps >= limit.steps) {
    return new LimitError(id, 'steps', limit.steps);
  }
  if (usage.input + usage.output - spent.tokens >= limit.tokens) {
    return new LimitError(id, 'tokens', limit.tokens);
  }
  return undefined;
}

function append({ calls: _calls, ...state }: State, messages: readonly Message[]): State {
  return { ...state, messages: [...state.messages, ...messages] };
}

// One question to the model, and its answer added to the messages.
async function think(job: Job, state: State): Promise<State> {
  const { scope } = job;
  scope.signal.throwIfAborted();
  const error = over(job, state);
  if (error) {
    const { steps, usage } = state;
    await scope.save?.({ ...state, spent: { steps, tokens: usage.input + usage.output } });
    throw error;
  }
  const plan = (await job.plan?.(state)) ?? {};
  const models = plan.model ? [plan.model] : job.models;
  const step = await ask(models, request(job, state, plan), scope);
  return {
    ...append(state, [{ role: 'assistant', content: step.blocks }]),
    usage: add(state.usage, step.usage),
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

/**
 * Asks the model and runs the tools it calls, until it gives its answer. What
 * comes next depends only on the last message, so a run can continue from any
 * saved state.
 *
 * @param first - The agent's settings and the run it is part of.
 * @returns The answer.
 */
export async function loop(first: Job): Promise<Reply<unknown>> {
  const { scope } = first;
  const empty: State = { messages: [], usage: nothing, steps: 0, reason: 'other' };
  let state = isstate(scope.state) ? scope.state : empty;
  let job = first;
  for (;;) {
    const calls = callsof(state.messages);
    const notes = calls.length > 0 ? [] : (scope.inbox?.() ?? []);
    if (calls.length > 0) {
      state = append(state, [await runcalls(job, state, calls)]);
      // The answer belongs to the call that was paused, and to no later one.
      job = { ...first, scope: { ...scope, answer: undefined } };
    } else if (notes.length > 0) {
      state = append(state, notes);
    } else if (state.messages.at(-1)?.role === 'assistant') {
      const res = await answer(job, state);
      if ('data' in res) {
        return res;
      }
      state = res;
    } else {
      state = await think(job, state);
    }
    await scope.save?.(state);
  }
}

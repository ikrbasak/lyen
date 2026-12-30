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
import { add, ask, nothing } from '#src/agent/step';
import { LimitError, SuspendedError, ValidationError } from '#src/run/error';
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
  /** Finished calls of the current step. */
  readonly results: readonly ResultBlock[];
  /** The paused call, with its own progress. */
  readonly paused: { readonly id: string; readonly state: unknown } | undefined;
}

function isstate(value: unknown): value is State {
  return typeof value === 'object' && value !== null && 'results' in value && 'usage' in value;
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function show(tool: Unit, data: unknown): unknown {
  return tool.show ? tool.show(data) : (data ?? 'Done');
}

async function runcall(job: Job, call: CallBlock, scope: Scope): Promise<ResultBlock> {
  const { id, name, input } = call;
  try {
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

// Runs the calls of one step at the same time. Finished calls survive a pause.
async function runcalls(job: Job, state: State, calls: readonly CallBlock[]): Promise<Message> {
  const { scope } = job;
  const results = new Map(state.results.map((result) => [result.id, result]));
  const rest = calls.filter(({ id }) => !results.has(id));
  const paused: { id: string; error: SuspendedError }[] = [];
  async function one(call: CallBlock): Promise<void> {
    const back = state.paused?.id === call.id;
    const inner: Scope = {
      ...scope,
      state: back ? state.paused.state : undefined,
      answer: back ? scope.answer : undefined,
      save: undefined,
    };
    try {
      results.set(call.id, await runcall(job, call, inner));
    } catch (error) {
      if (!(error instanceof SuspendedError)) {
        throw error;
      }
      paused.push({ id: call.id, error });
    }
  }
  await Promise.all(rest.map(async (call) => one(call)));
  const [first] = paused;
  if (first) {
    const { id, question, until } = first.error;
    const next: State = {
      ...state,
      results: [...results.values()],
      paused: { id: first.id, state: first.error.state },
    };
    throw new SuspendedError({ id, question, until, state: next });
  }
  const content = calls.flatMap(({ id }) => results.get(id) ?? []);
  return { role: 'tool', content };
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
  return {
    messages: messages ?? [...system, ...job.messages, ...state.messages],
    tools: tools ? job.specs.filter(({ name }) => tools.includes(name)) : job.specs,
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

function check({ id, limit }: Job, { steps, usage }: State): void {
  if (steps >= limit.steps) {
    throw new LimitError(id, 'steps', limit.steps);
  }
  if (usage.input + usage.output >= limit.tokens) {
    throw new LimitError(id, 'tokens', limit.tokens);
  }
}

// One question to the model, and its answer added to the messages.
async function think(job: Job, state: State): Promise<{ state: State; reason: Reason }> {
  check(job, state);
  const plan = (await job.plan?.(state)) ?? {};
  const models = plan.model ? [plan.model] : job.models;
  const step = await ask(models, request(job, state, plan), job.scope);
  const next: State = {
    messages: [...state.messages, { role: 'assistant', content: step.blocks }],
    usage: add(state.usage, step.usage),
    steps: state.steps + 1,
    results: [],
    paused: undefined,
  };
  return { state: next, reason: step.reason };
}

function done(state: State, message: Message): State {
  const messages = [...state.messages, message];
  return { ...state, messages, results: [], paused: undefined };
}

async function answer(job: Job, state: State, why: Reason): Promise<Reply<unknown> | State> {
  const { messages, usage, steps } = state;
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
    return done(state, { role: 'user', content });
  }
}

/**
 * Asks the model and runs the tools it calls, until it gives its answer.
 *
 * @param first - The agent's settings and the run it is part of.
 * @returns The answer.
 */
export async function loop(first: Job): Promise<Reply<unknown>> {
  const { scope } = first;
  const empty: State = { messages: [], usage: nothing, steps: 0, results: [], paused: undefined };
  let state = isstate(scope.state) ? scope.state : empty;
  let job = first;
  for (;;) {
    const calls = callsof(state.messages);
    if (calls.length > 0) {
      state = done(state, await runcalls(job, state, calls));
      await scope.save?.(state);
      // The answer belongs to the call that was paused, and to no later one.
      job = { ...first, scope: { ...scope, answer: undefined } };
    }
    const next = await think(job, state);
    ({ state } = next);
    await scope.save?.(state);
    if (callsof(state.messages).length === 0) {
      const res = await answer(job, state, next.reason);
      if ('data' in res) {
        return res;
      }
      state = res;
    }
  }
}

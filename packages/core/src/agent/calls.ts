import { isattached } from '#src/agent/attach';
import type { Crew } from '#src/agent/crew';
import { hide } from '#src/agent/hidden';
import type { Hidden } from '#src/agent/hidden';
import { hooked } from '#src/agent/hooks';
import type { Job, State } from '#src/agent/job';
import type { CallBlock, Message, ResultBlock } from '#src/agent/message';
import { prompt } from '#src/agent/prompt';
import { SuspendedError } from '#src/run/error';
import { many } from '#src/run/many';
import { nest } from '#src/run/nest';
import type { Scope } from '#src/run/scope';
import { exec, find, reason } from '#src/tool/exec';
import type { Unit } from '#src/tool/exec';

function isresult(value: unknown): value is ResultBlock {
  return typeof value === 'object' && value !== null && 'failed' in value;
}

function stranger(input: unknown): unknown {
  return typeof input === 'object' && input !== null && 'prompt' in input
    ? { prompt: input.prompt }
    : input;
}

function show(tool: Unit, result: unknown): Pick<ResultBlock, 'data' | 'files'> {
  const seen = tool.show ? tool.show(result) : (result ?? 'Done');
  if (!isattached(seen)) {
    return { data: seen };
  }
  const { data, files } = seen;
  return { data: data ?? 'Done', ...(files.length > 0 && { files }) };
}

type Desk = { readonly job: Job; readonly hidden: Hidden };

async function perform({ job, hidden }: Desk, call: CallBlock, scope: Scope): Promise<ResultBlock> {
  const { id, name, input } = call;
  try {
    if (hidden.has(name)) {
      throw new Error(hidden.why(name));
    }
    if (job.varied && !Object.hasOwn(job.tools, name)) {
      throw new Error(`The tool "${name}" does not exist, or is no longer available`);
    }
    const tool = find(job.tools, name);
    const data = await exec({
      name,
      tool,
      deps: job.deps,
      input,
      scope: { ...scope, call: id },
    });
    return { type: 'result', id, name, ...show(tool, data), failed: false };
  } catch (error) {
    if (error instanceof SuspendedError || job.scope.signal.aborted) {
      throw error;
    }
    // The model sees the error, so that it can correct itself.
    return { type: 'result', id, name, data: reason(error), failed: true };
  }
}

async function runcall(desk: Desk, asked: CallBlock, scope: Scope): Promise<ResultBlock> {
  const { job, hidden } = desk;
  const { id, name } = asked;
  const known = Object.hasOwn(job.tools, name) && !hidden.has(name);
  const tool = known ? job.tools[name] : undefined;
  // A model must not choose whose memory another agent reads. A hook may.
  const call = tool?.input === prompt ? { ...asked, input: stranger(asked.input) } : asked;
  const res = await hooked({ bound: job.hooks, tool, call, scope }, async (next, own) =>
    perform(desk, next, own),
  );
  if (res.failed || !job.guards.has('result')) {
    return res;
  }
  try {
    return await job.guards.result(res);
  } catch (error) {
    job.scope.signal.throwIfAborted();
    return { type: 'result', id, name, data: reason(error), failed: true };
  }
}

// A call that runs aside was checked before it started.
const open: Hidden = { has: () => false, why: () => '' };

/**
 * Runs one call apart from the others.
 *
 * @param job - The agent's settings and the run it is part of.
 * @param call - What the model asked for.
 * @param scope - The scope of the call.
 * @returns The result, or the error for the model.
 */
export async function runaside(job: Job, call: CallBlock, scope: Scope): Promise<ResultBlock> {
  return runcall({ job: { ...job, scope }, hidden: open }, call, scope);
}

function aside({ tools }: Job, { name }: CallBlock): boolean {
  return Object.hasOwn(tools, name) && tools[name]?.background === true;
}

export function callsof(messages: readonly Message[]): readonly CallBlock[] {
  const message = messages.at(-1);
  if (message?.role !== 'assistant') {
    return [];
  }
  // Its provider has run the others.
  return message.content.flatMap((block) =>
    block.type === 'call' && block.by === undefined ? [block] : [],
  );
}

/**
 * Runs the tools that the model called.
 *
 * @param job - The agent's settings and the run it is part of.
 * @param state - How far the agent is.
 * @param crew - Takes the calls that run in the background.
 * @returns The message with the results.
 */
export async function runcalls(job: Job, state: State, crew: Crew): Promise<Message> {
  const calls = callsof(state.messages);
  const hidden = hide(job, [...job.history, ...job.messages, ...state.messages]);
  const saved = state.calls === undefined ? undefined : { state: state.calls };
  const results = await nest(
    job.scope,
    saved,
    (inner): State => ({ ...state, calls: inner }),
    async (scope) =>
      many(
        { ...scope, inbox: undefined, mail: undefined },
        { count: calls.length },
        async (at, own) => {
          const call = calls[at];
          if (call && !hidden.has(call.name) && aside(job, call)) {
            return crew.start(`${state.steps}/${at}`, call);
          }
          return call && runcall({ job, hidden }, call, own);
        },
      ),
  );
  return { role: 'tool', content: results.filter((result) => isresult(result)) };
}

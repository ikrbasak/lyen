import type { Job, State } from '#src/agent/job';
import type { CallBlock, Message, ResultBlock } from '#src/agent/message';
import { prompt } from '#src/agent/prompt';
import { locked } from '#src/agent/skill';
import { SuspendedError } from '#src/run/error';
import { many } from '#src/run/many';
import { nest } from '#src/run/nest';
import type { Scope } from '#src/run/scope';
import { exec, find } from '#src/tool/exec';
import type { Unit } from '#src/tool/exec';

function isresult(value: unknown): value is ResultBlock {
  return typeof value === 'object' && value !== null && 'failed' in value;
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function stranger(input: unknown): unknown {
  return typeof input === 'object' && input !== null && 'prompt' in input
    ? { prompt: input.prompt }
    : input;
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
    // A model must not choose whose memory another agent reads.
    const own = tool.input === prompt ? stranger(input) : input;
    const data = await exec({ name, tool, deps: job.deps, input: own, scope });
    const res: ResultBlock = { type: 'result', id, name, data: show(tool, data), failed: false };
    return job.guards.has('result') ? await job.guards.result(res) : res;
  } catch (error) {
    if (error instanceof SuspendedError || job.scope.signal.aborted) {
      throw error;
    }
    // The model sees the error, so that it can correct itself.
    return { type: 'result', id, name, data: reason(error), failed: true };
  }
}

/**
 * Runs the tools that the model called.
 *
 * @param job - The agent's settings and the run it is part of.
 * @param state - How far the agent is.
 * @param calls - What the model asked for.
 * @returns The message with the results.
 */
export async function runcalls(
  job: Job,
  state: State,
  calls: readonly CallBlock[],
): Promise<Message> {
  const hidden = locked(job.skills, [...job.history, ...job.messages, ...state.messages]);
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

export function callsof(messages: readonly Message[]): readonly CallBlock[] {
  const message = messages.at(-1);
  if (message?.role !== 'assistant') {
    return [];
  }
  return message.content.filter((block) => block.type === 'call');
}

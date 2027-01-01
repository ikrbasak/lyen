import { callsof } from '#src/agent/calls';
import { append } from '#src/agent/reply';
import type { Job, State } from '#src/agent/job';
import type { CallBlock, Message, ResultBlock } from '#src/agent/message';
import { doneof } from '#src/run/many';
import { GuardError } from '#src/run/error';
import type { Mail, News } from '#src/talk/mail';

const cfg = {
  cut: 'Interrupted by a new message of the user. It may have done a part of its work.',
} as const;

export function ismessages(value: unknown): value is { readonly messages: readonly Message[] } {
  return typeof value === 'object' && value !== null && 'messages' in value;
}

// The ids of what people said, from the input of an agent and what followed.
export function idsof(input: unknown, more: readonly Message[]): ReadonlySet<string> {
  const all = [...(ismessages(input) ? input.messages : []), ...more];
  return new Set(all.flatMap((message) => (message.role === 'user' ? (message.id ?? []) : [])));
}

function add(job: Job, state: State, messages: readonly Message[]): State {
  const { scope } = job;
  for (const message of messages) {
    scope.emit?.({ type: 'message', message, path: scope.path });
  }
  return messages.length > 0 ? append(state, messages) : state;
}

function isresult(value: unknown): value is ResultBlock {
  return typeof value === 'object' && value !== null && 'failed' in value;
}

/**
 * Gives up the calls that have not finished, so that the model can answer.
 *
 * @param job - The agent's settings and the run it is part of.
 * @param state - How far the agent is.
 * @param calls - The open calls.
 * @returns The state with a result for each call.
 */
export function giveup(job: Job, state: State, calls: readonly CallBlock[]): State {
  const { scope } = job;
  const done = doneof(state.calls);
  const content = calls.map((call, at): ResultBlock => {
    const { id, name } = call;
    const old = done(at);
    if (isresult(old)) {
      return old;
    }
    scope.emit?.({ type: 'fail', error: cfg.cut, call: id, path: [...scope.path, name] });
    return { type: 'result', id, name, data: cfg.cut, failed: true };
  });
  return append(state, [{ role: 'tool', content }]);
}

async function checked(job: Job, { messages, refuse }: News): Promise<readonly Message[]> {
  try {
    return await job.guards.input(messages);
  } catch (error) {
    if (!(error instanceof GuardError)) {
      throw error;
    }
    // It must not end a run that works on something else.
    await refuse();
    return [];
  }
}

// Reads what people said in the conversation of the run.
async function heard(job: Job, state: State, mail: Mail): Promise<State> {
  const news = await mail.read(idsof({ messages: job.messages }, state.messages));
  // A message can interrupt the run while it is being read.
  job.scope.signal.throwIfAborted();
  const calls = callsof(state.messages);
  if (calls.length > 0) {
    return news.cut ? giveup(job, state, calls) : state;
  }
  return news.messages.length > 0 ? add(job, state, await checked(job, news)) : state;
}

/**
 * Reads what people said since the last step.
 *
 * @param job - The agent's settings and the run it is part of.
 * @param state - How far the agent is, as it was saved.
 * @param busy - Whether there are open tool calls, which only some messages can interrupt.
 * @returns The state with the messages, or the same state if there is nothing to read now.
 */
export async function hear(job: Job, state: State, busy: boolean): Promise<State> {
  const { mail, inbox } = job.scope;
  const next = mail ? await heard(job, state, mail) : state;
  // Those of `app.nudge` are gone once they are taken, so they come last.
  const notes = busy || next !== state ? [] : (inbox?.() ?? []);
  return notes.length > 0 ? add(job, state, await job.guards.input(notes)) : next;
}

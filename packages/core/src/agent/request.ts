import { hide, permit } from '#src/agent/hidden';
import type { Job, Plan, State } from '#src/agent/job';
import type { Message } from '#src/agent/message';
import type { ModelRequest } from '#src/agent/model';
import { json } from '#src/tool/schema';

// An id differs each time, so with it no provider or cache would see the same request twice.
function plain(message: Message): Message {
  if (message.role !== 'user' || message.id === undefined) {
    return message;
  }
  const { id: _id, ...rest } = message;
  return rest;
}

// What the model gets for the next step.
export function request(job: Job, state: State, plan: Plan): ModelRequest {
  const { tools, choice = 'auto', settings, messages } = plan;
  const system = job.system
    .filter((content) => content !== '')
    .map((content): Message => ({ role: 'system', content }));
  const talk = [...job.history, ...job.messages, ...state.messages];
  const hidden = hide(job, talk);
  permit(job, hidden, choice);
  const shown = job.specs.filter(({ name }) => !hidden.has(name));
  const hosted = job.hosted.filter(({ name }) => tools?.includes(name) ?? true);
  const all = messages ?? [...system, ...(job.press?.view(state) ?? talk)];
  return {
    messages: all.map((message) => plain(message)),
    tools: tools ? shown.filter(({ name }) => tools.includes(name)) : shown,
    ...(hosted.length > 0 && { hosted }),
    choice,
    format: job.output && json(job.output),
    settings: { ...job.settings, ...settings },
    signal: job.scope.signal,
  };
}

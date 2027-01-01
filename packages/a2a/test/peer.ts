import { randomUUID } from 'node:crypto';
import { Role, TaskState } from '@a2a-js/sdk';
import type { Message, Part, StreamResponse, Task } from '@a2a-js/sdk';
import { ClientFactory } from '@a2a-js/sdk/client';
import type { Client } from '@a2a-js/sdk/client';
import { listen } from '#test/host';
import type { Host } from '#test/host';
import type { Site } from '#test/app';

// Answers requests as an app would.
export function route({ server }: Site, caller = 'ada'): Host['answer'] {
  return async (req) =>
    req.method === 'GET' ? server.describe(req) : server.fetch(req, { caller });
}

// Serves a site over real HTTP.
export async function open(site: Site): Promise<Host> {
  return listen(route(site));
}

// The client of the official SDK, which knows nothing of ours.
export async function dial(host: Host, { server }: Site): Promise<Client> {
  // The card names the public address, and only the test knows the port.
  const card = JSON.stringify(server.card).replace('http://127.0.0.1/a2a', host.url);
  const near = await listen(async () => new Response(card));
  return new ClientFactory().createFromUrl(near.url);
}

export function text(value: string): Part {
  return {
    content: { $case: 'text', value },
    metadata: undefined,
    filename: '',
    mediaType: 'text/plain',
  };
}

export function say(value: string, more: Partial<Message> = {}): Message {
  return {
    messageId: randomUUID(),
    contextId: '',
    taskId: '',
    role: Role.ROLE_USER,
    parts: [text(value)],
    metadata: undefined,
    extensions: [],
    referenceTaskIds: [],
    ...more,
  };
}

export function words(parts: readonly Part[] = []): string {
  return parts.map(({ content }) => (content?.$case === 'text' ? content.value : '')).join('');
}

export function request(message: Message): Parameters<Client['sendMessage']>[0] {
  return { tenant: '', message, configuration: undefined, metadata: undefined };
}

export async function send(client: Client, message: Message): Promise<Task> {
  const res = await client.sendMessage(request(message));
  if (!('status' in res)) {
    throw new Error('The agent sent a message and no task');
  }
  return res;
}

// What a caller reads of a task.
export function brief(task: Task): {
  readonly state: string;
  readonly said: string;
  readonly made: string;
} {
  const { status, artifacts } = task;
  return {
    state: TaskState[status?.state ?? 0] ?? '',
    said: words(status?.message?.parts),
    made: artifacts.map(({ parts }) => words(parts)).join('|'),
  };
}

// Waits for one kind of event.
export function on(kind: string, done: (kind: string) => void): (seen: string) => void {
  return (seen) => {
    if (seen === kind) {
      done(seen);
    }
  };
}

function ignore(): void {
  // Nobody waits for it.
}

// Applies a stream, as the protocol says, and returns what is left at its end.
export async function collect(
  stream: AsyncIterable<StreamResponse>,
  // Called with the kind of each event, or only of one.
  see: (kind: string) => void = ignore,
): Promise<{
  readonly kinds: readonly string[];
  readonly states: readonly string[];
  readonly made: string;
  readonly task: string;
}> {
  const kinds: string[] = [];
  const states: string[] = [];
  let [made, task] = ['', ''];
  for await (const { payload } of stream) {
    kinds.push(payload?.$case ?? 'nothing');
    see(payload?.$case ?? 'nothing');
    if (payload?.$case === 'task') {
      ({ id: task } = payload.value);
    }
    if (payload?.$case === 'statusUpdate') {
      states.push(TaskState[payload.value.status?.state ?? 0] ?? '');
    }
    if (payload?.$case === 'artifactUpdate') {
      const more = words(payload.value.artifact?.parts);
      made = payload.value.append ? made + more : more;
    }
  }
  return { kinds, states, made, task };
}

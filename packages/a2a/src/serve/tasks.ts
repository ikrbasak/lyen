import { createHash, randomUUIDv7 } from 'node:crypto';
import { isdata } from '#src/data';
import { alone } from '#src/serve/desk';
import type { Call, Desk } from '#src/serve/desk';
import { FaultError, invalid } from '#src/serve/fault';
import { promptof } from '#src/serve/input';
import type { Said } from '#src/wire';

const cfg = { page: 500 } as const;
const shape = /^(?<one>.{8})(?<two>.{4}).(?<three>.{3}).(?<four>.{3})(?<five>.{12}).*$/u;

/** A task of a caller. How it is doing is not here: only its run knows that. */
export type Task = {
  readonly id: string;
  readonly caller: string;
  /** The conversation it belongs to. */
  readonly context: string;
  /** When it began. */
  readonly time: number;
  /** What the caller said first. */
  readonly first: Said;
  /** Whether its run was handed to the workers. Without it, a crash came between. */
  readonly queued?: boolean;
};

/** Something that a caller said later, as an answer. */
export type Later = { readonly message: Said; readonly time: number; readonly pause: string };

const enc = encodeURIComponent;

export function rootof(server: string): string {
  return `a2a/${enc(server)}/`;
}

// Says where something of a task is kept. The caller is part of it, so nobody finds the tasks of
// someone else.
export function keyof(
  server: string,
  kind: 'task' | 'said' | 'push',
  ...path: readonly string[]
): string {
  return `${rootof(server)}${kind}/${path.map((step) => enc(step)).join('/')}`;
}

export function istask(value: unknown): value is Task {
  return isdata(value) && 'first' in value && 'caller' in value && 'context' in value;
}

export function islater(value: unknown): value is Later {
  return isdata(value) && 'message' in value && 'pause' in value;
}

// The same message of the same caller always gets the same id, so that one that comes twice cannot
// begin two tasks. It has the shape of a UUID of version 8.
function idof(...parts: readonly string[]): string {
  const hash = createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  return hash.replace(shape, '$<one>-$<two>-8$<three>-a$<four>-$<five>');
}

function same(one: Said, two: Said): boolean {
  return JSON.stringify(one.content) === JSON.stringify(two.content);
}

// Begins the task of a message, or finds it if the message has come before.
export async function begin(
  { app, agent, opts }: Desk,
  { caller, context: deps }: Call,
  message: Said,
): Promise<Task> {
  const { store, id: server, files, keep, retry } = opts;
  const content = promptof(message.content, files);
  const id = idof(server, caller, message.id);
  const key = keyof(server, 'task', caller, id);
  return alone(store, id, async () => {
    const { context = randomUUIDv7() } = message;
    const fresh: Task = { id, caller, context, time: Date.now(), first: message };
    const old = (await store.add(key, fresh)) ? undefined : await store.get(key);
    const task = istask(old) ? old : fresh;
    if (!same(task.first, message)) {
      throw invalid('message.messageId', 'This id was used for another message');
    }
    if (task.queued !== true) {
      const user = `${rootof(server)}${enc(caller)}`;
      const input = {
        messages: [{ role: 'user', content }],
        thread: `${user}/${enc(task.context)}`,
        user,
      };
      await app.queue(agent, input, {
        id,
        keep,
        ...(deps && { context: deps }),
        ...(retry && { retry }),
      });
      await store.set(key, { ...task, queued: true } satisfies Task);
    }
    return task;
  });
}

// Finds a task of a caller. That of another caller is as unknown as one that never was.
export async function find({ opts }: Desk, caller: string, id: string): Promise<Task> {
  const task = await opts.store.get(keyof(opts.id, 'task', caller, id));
  if (!istask(task)) {
    throw new FaultError('missing', 'Task not found');
  }
  return task;
}

// Reads what a caller said after the first message, in order.
export async function later({ opts }: Desk, { caller, id }: Task): Promise<readonly Said[]> {
  const list = await opts.store.list(`${keyof(opts.id, 'said', caller, id)}/`);
  return list
    .flatMap(({ value }) => (islater(value) ? [value] : []))
    .toSorted((one, two) => one.time - two.time)
    .map(({ message }) => message);
}

// Forgets a task and all that belongs to it.
export async function forget({ opts }: Desk, { caller, id }: Task): Promise<void> {
  const { store, id: server } = opts;
  await store.clear(`${keyof(server, 'said', caller, id)}/`);
  await store.clear(`${keyof(server, 'push', caller, id)}/`);
  // Last, so that a crash leaves nothing that nobody finds.
  await store.delete(keyof(server, 'task', caller, id));
}

// Reads tasks page by page.
export async function* tasks({ opts }: Desk, caller?: string): AsyncGenerator<Task> {
  const prefix =
    caller === undefined ? `${rootof(opts.id)}task/` : `${keyof(opts.id, 'task', caller)}/`;
  let after = prefix;
  for (;;) {
    const page = await opts.store.list(prefix, { after, first: cfg.page });
    for (const { value } of page) {
      if (istask(value)) {
        yield value;
      }
    }
    const last = page.at(-1);
    if (!last) {
      return;
    }
    after = last.key;
  }
}

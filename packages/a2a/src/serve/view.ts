import { createHash } from 'node:crypto';
import { NotFoundError } from '@lyen/core';
import type { Peeked } from '@lyen/core';
import { isdata } from '#src/data';
import type { Data } from '#src/data';
import type { Desk } from '#src/serve/desk';
import { FaultError } from '#src/serve/fault';
import { wordsof } from '#src/serve/input';
import { later } from '#src/serve/tasks';
import type { Task } from '#src/serve/tasks';
import { messageof, partof, states } from '#src/wire';
import type { Content, State } from '#src/wire';

const cfg = { mark: 16 } as const;

/** How a task is doing. */
export type View = {
  readonly task: Task;
  readonly state: State;
  /** Since when. */
  readonly time: number;
  /** What the caller reads about it. */
  readonly words?: string;
  /** What the run asks. */
  readonly question?: unknown;
  readonly content?: readonly Content[];
};

type Seen = Pick<View, 'state' | 'words' | 'question' | 'content'>;

function islist(value: unknown): value is readonly Content[] {
  return Array.isArray(value) && value.every((item) => isdata(item) && 'type' in item);
}

// Another agent must not take a poor answer for a good one, so a goal that was not reached is part
// of it.
function main(data: unknown, goal: unknown): Content {
  if (isdata(goal) && goal.reached === false) {
    return { type: 'data', data: { answer: data, missing: goal.missing } };
  }
  return typeof data === 'string'
    ? { type: 'text', text: data }
    : { type: 'data', data: data ?? {} };
}

// What an agent returned, as another agent may see it.
function result(reply: unknown): readonly Content[] {
  const { data, files, goal } = isdata(reply) ? reply : { data: reply };
  return [main(data, goal), ...(islist(files) ? files : [])];
}

// What the caller may read of a question, or nothing if someone else must answer it.
function asked({ opts }: Desk, question: unknown): string | undefined {
  const { ask = false } = opts;
  if (typeof ask === 'function') {
    return ask(question);
  }
  return ask ? wordsof(question) : undefined;
}

function read(desk: Desk, seen: Peeked<unknown>): Seen {
  const { opts } = desk;
  if (seen.status === 'paused') {
    const words = asked(desk, seen.question);
    return words === undefined
      ? { state: 'auth', words: 'Someone on the side of the agent must approve or answer first.' }
      : { state: 'input', words, question: seen.question };
  }
  if (seen.status === 'failed') {
    return { state: 'failed', words: opts.explain?.(seen.error) ?? 'The agent failed.' };
  }
  if (seen.status === 'done') {
    return { state: 'completed', content: result(seen.data) };
  }
  if (seen.status === 'stopped') {
    return { state: 'canceled' };
  }
  return { state: seen.status === 'queued' ? 'submitted' : 'working' };
}

// Looks at a task.
export async function look(desk: Desk, task: Task): Promise<View> {
  try {
    const seen = await desk.app.peek(desk.agent, task.id);
    return { task, time: seen.time, ...read(desk, seen) };
  } catch (error) {
    if (!(error instanceof NotFoundError)) {
      throw error;
    }
    if (task.queued !== true) {
      // It is just being handed over, or a crash came between. The message then comes again.
      return { task, time: task.time, state: 'submitted' };
    }
    throw new FaultError('missing', 'Task not found');
  }
}

// Tells one question from the next. The time alone is not enough, because a fast run can ask twice
// in the same millisecond.
export function markof({ time, question, words = '' }: View): string {
  const text = JSON.stringify([words, question]);
  return `${time}-${createHash('sha256').update(text).digest('base64url').slice(0, cfg.mark)}`;
}

function stamp(time: number): string {
  return new Date(time).toISOString();
}

// Writes the status of a task.
export function statusof(view: View): Data {
  const { task, state, time, words } = view;
  const { id, context } = task;
  const message =
    words !== undefined &&
    messageof({
      // The same question always has the same id, and the next one another.
      id: `${id}-${markof(view)}`,
      role: 'agent',
      task: id,
      context,
      content: [{ type: 'text', text: words }],
    });
  return { state: states[state], timestamp: stamp(time), ...(message !== false && { message }) };
}

/** The one artifact of a task. */
export const artifact = 'answer';

export function artifactof(content: readonly Content[]): Data {
  return { artifactId: artifact, name: 'Answer', parts: content.map((block) => partof(block)) };
}

/** How much of a task to write. */
export type Extent = {
  /** The most messages. All by default. */
  readonly history?: number | undefined;
  readonly artifacts?: boolean;
};

// Writes a task.
export async function taskof(
  desk: Desk,
  view: View,
  { history: most, artifacts = true }: Extent = {},
): Promise<Data> {
  const { task, content } = view;
  const { id, context, first } = task;
  const said = most === 0 ? [] : [first, ...(await later(desk, task))];
  const history = said
    .slice(most === undefined ? 0 : -most)
    .map((message) => messageof({ ...message, task: id, context }));
  return {
    id,
    contextId: context,
    status: statusof(view),
    ...(artifacts && content && { artifacts: [artifactof(content)] }),
    ...(history.length > 0 && { history }),
  };
}

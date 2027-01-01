import { setTimeout } from 'node:timers/promises';
import type { Event } from '@lyen/core';
import type { Data } from '#src/data';
import type { Desk } from '#src/serve/desk';
import type { Task } from '#src/serve/tasks';
import { artifact, artifactof, look, statusof, taskof } from '#src/serve/view';
import type { View } from '#src/serve/view';
import { isover, partof } from '#src/wire';

const cfg = { pause: 250 } as const;

// Whether nothing more happens until the caller does something.
export function rests({ state }: View): boolean {
  return isover(state) || state === 'input';
}

function headof({ id, context }: Task): Data {
  return { taskId: id, contextId: context };
}

function changed(view: View): Data {
  return { statusUpdate: { ...headof(view.task), status: statusof(view) } };
}

// A piece of the answer. A new message of the agent replaces what it wrote before, because only the
// last one is the answer.
function written(task: Task, words: string, append: boolean): Data {
  const part = partof({ type: 'text', text: words });
  const piece = { artifactId: artifact, name: 'Answer', parts: [part] };
  return { artifactUpdate: { ...headof(task), artifact: piece, append, lastChunk: false } };
}

// What the caller learns of the events of a run: that it works, its text, and what `progress` says.
async function* pieces(
  { opts }: Desk,
  task: Task,
  events: AsyncIterable<Event>,
): AsyncGenerator<Data, void> {
  const now = { working: false, message: '' };
  function works(words?: string): Data {
    now.working = true;
    const view: View = { task, state: 'working', time: Date.now() };
    return changed(words === undefined ? view : { ...view, words });
  }
  for await (const event of events) {
    const words = opts.progress?.(event);
    if (words !== undefined || !now.working) {
      yield works(words);
    }
    if (event.type === 'text' && event.path.length === 1) {
      yield written(task, event.text, event.message === now.message);
      now.message = event.message;
    }
  }
}

async function pause(signal: AbortSignal): Promise<unknown> {
  return setTimeout(cfg.pause, undefined, { signal });
}

// Follows a task: first the task itself, and then what happens, until it is over or asks the caller.
export async function* updates(
  desk: Desk,
  task: Task,
  signal: AbortSignal,
): AsyncGenerator<Data, void> {
  let now = await look(desk, task);
  yield { task: await taskof(desk, now) };
  while (!rests(now)) {
    if (now.state !== 'auth') {
      const run = desk.app.follow(desk.agent, task.id, { signal });
      yield* pieces(desk, task, run);
      // How it ended is looked up, also if the process that had it is gone.
      await Promise.allSettled([run.result]);
    }
    signal.throwIfAborted();
    const next = await look(desk, task);
    if (next.state === now.state && next.time === now.time) {
      await pause(signal);
    } else {
      if (next.content) {
        const whole = { artifact: artifactof(next.content), append: false, lastChunk: true };
        yield { artifactUpdate: { ...headof(task), ...whole } };
      }
      yield changed(next);
    }
    now = next;
  }
}

// Waits until a task is over or needs someone.
export async function settled(desk: Desk, task: Task, signal: AbortSignal): Promise<View> {
  let now = await look(desk, task);
  while (!rests(now) && now.state !== 'auth') {
    signal.throwIfAborted();
    await Promise.allSettled([desk.app.result(desk.agent, task.id, { signal })]);
    const next = await look(desk, task);
    if (next.state === now.state && next.time === now.time) {
      await pause(signal);
    }
    now = next;
  }
  return now;
}

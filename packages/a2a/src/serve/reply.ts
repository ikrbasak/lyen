import { NotFoundError } from '@lyen/core';
import { alone, patient } from '#src/serve/desk';
import type { Call, Desk } from '#src/serve/desk';
import { FaultError, invalid } from '#src/serve/fault';
import { answerof } from '#src/serve/input';
import { begin, find, islater, keyof } from '#src/serve/tasks';
import type { Later, Task } from '#src/serve/tasks';
import { look, markof } from '#src/serve/view';
import { isover } from '#src/wire';
import type { Said } from '#src/wire';

function closed(): FaultError {
  return new FaultError(
    'unsupported',
    'The task does not ask for anything. Wait for it, or begin a new one',
  );
}

// Hands an answer to the run. It is saved with the question that it is for, so a message that
// comes twice is never taken as the answer to the next question.
async function answer(desk: Desk, task: Task, message: Said): Promise<void> {
  const { app, opts } = desk;
  const { store, id: server } = opts;
  const key = keyof(server, 'said', task.caller, task.id, message.id);
  const old = await store.get(key);
  const view = await look(desk, task);
  if (islater(old) && (view.state !== 'input' || old.pause !== markof(view))) {
    return;
  }
  if (message.id === task.first.id) {
    return;
  }
  if (view.state !== 'input') {
    throw isover(view.state)
      ? new FaultError('unsupported', 'The task is over. Begin a new one')
      : closed();
  }
  const value = answerof(view.question, message);
  await store.set(key, { message, time: Date.now(), pause: markof(view) } satisfies Later);
  try {
    await patient(async () => app.answer(task.id, value, { time: view.time }));
  } catch (error) {
    if (error instanceof NotFoundError) {
      throw closed();
    }
    throw error;
  }
}

// Takes a message of a caller: the first one of a task, or an answer.
export async function take(desk: Desk, call: Call, message: Said): Promise<Task> {
  if (message.task === undefined) {
    return begin(desk, call, message);
  }
  const task = await find(desk, call.caller, message.task);
  if (message.context !== undefined && message.context !== task.context) {
    throw invalid('message.contextId', 'The task belongs to another context');
  }
  await alone(desk.opts.store, task.id, async () => answer(desk, task, message));
  return task;
}

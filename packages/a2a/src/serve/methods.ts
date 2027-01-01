import { NotFoundError } from '@lyen/core';
import type { Data } from '#src/data';
import { patient } from '#src/serve/desk';
import type { Call, Desk } from '#src/serve/desk';
import { FaultError } from '#src/serve/fault';
import { settled, updates } from '#src/serve/live';
import { historyof, idof, listingof, sendingof, tokenof } from '#src/serve/params';
import { configs, offered, shown, subscribe, unsubscribe, wanted } from '#src/serve/push';
import { take } from '#src/serve/reply';
import { find, tasks } from '#src/serve/tasks';
import type { Task } from '#src/serve/tasks';
import { look, taskof } from '#src/serve/view';
import type { Extent, View } from '#src/serve/view';
import { isover } from '#src/wire';

const cfg = { stop: 10_000 } as const;

type Method = (desk: Desk, call: Call, params: Data) => Promise<unknown>;

// Takes a message, and notes where its sender wants to be told.
async function taken(
  desk: Desk,
  call: Call,
  params: Data,
): Promise<{ readonly task: Task; readonly history: number | undefined; readonly now: boolean }> {
  const { message, push, history, now } = sendingof(params);
  const config = push && wanted(desk, push);
  const task = await take(desk, call, message);
  if (config) {
    await subscribe(desk, task, config);
  }
  return { task, history, now };
}

async function cancel(desk: Desk, { caller, signal }: Call, params: Data): Promise<Data> {
  const { app, agent } = desk;
  const task = await find(desk, caller, idof(params, 'id'));
  const before = await look(desk, task);
  if (isover(before.state)) {
    throw new FaultError('final', 'The task is over');
  }
  try {
    await patient(async () => app.stop(task.id));
    // Stopping ends when the work does, a moment before the run says so.
    const ends = AbortSignal.any([signal, AbortSignal.timeout(cfg.stop)]);
    await Promise.allSettled([app.result(agent, task.id, { signal: ends })]);
  } catch (error) {
    if (!(error instanceof NotFoundError)) {
      throw error;
    }
  }
  const now = await look(desk, task);
  if (now.state !== 'canceled') {
    throw new FaultError(
      'final',
      isover(now.state) ? 'The task is over' : 'It cannot be canceled now',
    );
  }
  return taskof(desk, now);
}

async function seen(desk: Desk, task: Task): Promise<readonly View[]> {
  try {
    return [await look(desk, task)];
  } catch (error) {
    if (error instanceof FaultError) {
      return [];
    }
    throw error;
  }
}

function newest(one: View, two: View): number {
  return two.time - one.time || (one.task.id < two.task.id ? -1 : 1);
}

// Without artifacts the field is left out, and with them it is there even if it is empty.
async function brief(desk: Desk, view: View, extent: Extent): Promise<Data> {
  const task = await taskof(desk, view, extent);
  return extent.artifacts === true ? { artifacts: [], ...task } : task;
}

async function list(desk: Desk, { caller }: Call, params: Data): Promise<Data> {
  const { context, state, after, size, token, history, artifacts } = listingof(params);
  const all: View[] = [];
  for await (const task of tasks(desk, caller)) {
    if (context === undefined || task.context === context) {
      const views = await seen(desk, task);
      all.push(
        ...views.filter((view) => (state ?? view.state) === view.state && view.time >= after),
      );
    }
  }
  const sorted = all.toSorted(newest);
  const rest = token
    ? sorted.filter(
        ({ time, task: { id } }) => time < token.time || (time === token.time && id > token.id),
      )
    : sorted;
  const page = rest.slice(0, size);
  const last = page.at(-1);
  return {
    tasks: await Promise.all(page.map(async (view) => brief(desk, view, { history, artifacts }))),
    nextPageToken: last && rest.length > size ? tokenof(last.time, last.task.id) : '',
    pageSize: size,
    totalSize: all.length,
  };
}

const send: Method = async (desk, call, params) => {
  const { task, history, now } = await taken(desk, call, params);
  const view = now ? await look(desk, task) : await settled(desk, task, call.signal);
  return { task: await taskof(desk, view, { history }) };
};

const get: Method = async (desk, { caller }, params) => {
  const history = historyof(params);
  const task = await find(desk, caller, idof(params, 'id'));
  return taskof(desk, await look(desk, task), { history });
};

const create: Method = async (desk, { caller }, params) => {
  const config = wanted(desk, params);
  const task = await find(desk, caller, idof(params, 'taskId'));
  await subscribe(desk, task, config);
  return shown(task.id, config);
};

const one: Method = async (desk, { caller }, params) => {
  offered(desk);
  const task = await find(desk, caller, idof(params, 'taskId'));
  const id = idof(params, 'id');
  const all = await configs(desk, task);
  const config = all.find((item) => item.id === id);
  if (!config) {
    throw new FaultError('missing', 'The task has no such configuration');
  }
  return shown(task.id, config);
};

const every: Method = async (desk, { caller }, params) => {
  offered(desk);
  const task = await find(desk, caller, idof(params, 'taskId'));
  const all = await configs(desk, task);
  return { configs: all.map((config) => shown(task.id, config)), nextPageToken: '' };
};

const remove: Method = async (desk, { caller }, params) => {
  offered(desk);
  const task = await find(desk, caller, idof(params, 'taskId'));
  await unsubscribe(desk, task, idof(params, 'id'));
  return {};
};

const extended: Method = async () => {
  throw new FaultError('unsupported', 'There is no other card than the public one');
};

/** The methods that answer once. */
export const methods: ReadonlyMap<string, Method> = new Map([
  ['SendMessage', send],
  ['GetTask', get],
  ['ListTasks', list],
  ['CancelTask', cancel],
  ['CreateTaskPushNotificationConfig', create],
  ['GetTaskPushNotificationConfig', one],
  ['ListTaskPushNotificationConfigs', every],
  ['DeleteTaskPushNotificationConfig', remove],
  ['GetExtendedAgentCard', extended],
]);

/** A method that goes on answering. */
export type Flow = (desk: Desk, call: Call, params: Data) => Promise<AsyncGenerator<Data, void>>;

const stream: Flow = async (desk, call, params) => {
  const { task } = await taken(desk, call, params);
  return updates(desk, task, call.signal);
};

const resume: Flow = async (desk, { caller, signal }, params) => {
  const task = await find(desk, caller, idof(params, 'id'));
  const { state } = await look(desk, task);
  if (isover(state)) {
    throw new FaultError('unsupported', 'The task is over. Read it with GetTask');
  }
  return updates(desk, task, signal);
};

/** The methods that go on answering. They reject before anything was sent, if the request is wrong. */
export const flows: ReadonlyMap<string, Flow> = new Map([
  ['SendStreamingMessage', stream],
  ['SubscribeToTask', resume],
]);

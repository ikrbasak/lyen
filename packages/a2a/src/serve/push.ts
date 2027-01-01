import { randomUUIDv7 } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { takeLease } from '@lyen/core';
import type { Store } from '@lyen/core';
import { isdata } from '#src/data';
import type { Data } from '#src/data';
import type { Desk } from '#src/serve/desk';
import { FaultError, invalid } from '#src/serve/fault';
import type { Working } from '#src/serve/options';
import { configof } from '#src/serve/params';
import type { Config } from '#src/serve/params';
import { permitted, post, reachof } from '#src/serve/post';
import type { Reach } from '#src/serve/post';
import { find, keyof, rootof } from '#src/serve/tasks';
import type { Task } from '#src/serve/tasks';
import { look, markof, taskof } from '#src/serve/view';
import { isover } from '#src/wire';

const cfg = {
  max: 10,
  poll: 1000,
  lease: 30_000,
  size: 20,
  page: 500,
  again: { tries: 8, first: 1000, grow: 4, last: 3_600_000 },
} as const;

/** A caller who wants to be told, and what it was told last. */
type Watch = {
  readonly config: Config;
  readonly caller: string;
  readonly task: string;
  readonly told?: string;
  readonly fails?: number;
  /** When to try again. */
  readonly until?: number;
};

function iswatch(value: unknown): value is Watch {
  return isdata(value) && 'config' in value && 'task' in value;
}

// Says whom callers may ask to be told.
export function offered({ opts }: Desk): Reach {
  if (!opts.push) {
    throw new FaultError('push', 'Push notifications are not supported');
  }
  return reachof(opts.push);
}

function placeof({ opts }: Desk, { caller, id }: Pick<Task, 'caller' | 'id'>): string {
  return `${keyof(opts.id, 'push', caller, id)}/`;
}

// The secrets are left out: whoever set them knows them.
export function shown(task: string, { id, url, auth }: Config): Data {
  return { taskId: task, id, url, ...(auth && { authentication: { scheme: auth.scheme } }) };
}

// Checks where a caller wants to be told.
export function wanted(desk: Desk, raw: unknown): Config {
  const reach = offered(desk);
  const config = configof(raw, randomUUIDv7());
  if (!permitted(new URL(config.url), reach)) {
    throw invalid('url', 'Notifications cannot be sent to this address');
  }
  return config;
}

export async function configs(desk: Desk, task: Task): Promise<readonly Config[]> {
  const all = await desk.opts.store.list(placeof(desk, task));
  return all.flatMap(({ value }) => (iswatch(value) ? [value.config] : []));
}

// Tells a caller from now on when a task changes.
export async function subscribe(desk: Desk, task: Task, config: Config): Promise<void> {
  const all = await configs(desk, task);
  const others = all.filter(({ id }) => id !== config.id);
  if (others.length >= cfg.max) {
    throw invalid('id', `A task can have at most ${cfg.max} of these`);
  }
  const key = placeof(desk, task) + encodeURIComponent(config.id);
  await desk.opts.store.set(key, { config, caller: task.caller, task: task.id } satisfies Watch);
}

export async function unsubscribe({ opts }: Desk, task: Task, id: string): Promise<void> {
  await opts.store.delete(keyof(opts.id, 'push', task.caller, task.id, id));
}

function headers({ token, auth }: Config): Readonly<Record<string, string>> {
  return {
    'content-type': 'application/a2a+json',
    ...(token !== undefined && { 'x-a2a-notification-token': token }),
    ...(auth && { authorization: `${auth.scheme} ${auth.credentials ?? ''}`.trim() }),
  };
}

function later(fails: number): number {
  const { first, grow, last } = cfg.again;
  return Date.now() + Math.min(first * grow ** (fails - 1), last);
}

// Writes what a caller was told, unless it no longer wants to be.
async function note(store: Store, key: string, watch: Watch): Promise<void> {
  if ((await store.get(key)) !== undefined) {
    await store.set(key, watch);
  }
}

async function send(desk: Desk, config: Config, body: Data, signal: AbortSignal): Promise<boolean> {
  try {
    const letter = { url: config.url, headers: headers(config), body: JSON.stringify(body) };
    return await post(letter, offered(desk), signal);
  } catch (error) {
    // The error can name the address, but not the secrets.
    desk.opts.log.warn({ err: error }, 'An A2A notification could not be sent');
    return false;
  }
}

// Tells one caller, if there is something new.
async function tell(desk: Desk, key: string, signal: AbortSignal): Promise<void> {
  const { store, log } = desk.opts;
  const watch = await store.get(key);
  if (!iswatch(watch) || (watch.until ?? 0) > Date.now()) {
    return;
  }
  const view = await look(desk, await find(desk, watch.caller, watch.task));
  const mark = `${view.state}/${markof(view)}`;
  if (mark === watch.told) {
    return;
  }
  if (await send(desk, watch.config, { task: await taskof(desk, view) }, signal)) {
    const { config, caller, task } = watch;
    await (isover(view.state)
      ? store.delete(key)
      : note(store, key, { config, caller, task, told: mark }));
    return;
  }
  const fails = (watch.fails ?? 0) + 1;
  if (signal.aborted) {
    return;
  }
  if (fails >= cfg.again.tries) {
    log.error({ task: watch.task }, 'An A2A caller could not be told, and is not tried again');
    await store.delete(key);
    return;
  }
  await note(store, key, { ...watch, fails, until: later(fails) });
}

async function visit(desk: Desk, key: string, signal: AbortSignal): Promise<void> {
  const { store, log } = desk.opts;
  try {
    const { lease } = await takeLease(store, key, cfg.lease);
    if (lease) {
      try {
        await tell(desk, key, AbortSignal.any([signal, lease.lost]));
      } finally {
        await lease.release();
      }
    }
  } catch (error) {
    if (error instanceof FaultError) {
      // The task is gone.
      await store.delete(key);
      return;
    }
    log.warn({ err: error }, 'An A2A notification has to wait');
  }
}

async function round(desk: Desk, signal: AbortSignal): Promise<void> {
  const prefix = `${rootof(desk.opts.id)}push/`;
  let after = prefix;
  while (!signal.aborted) {
    const page = await desk.opts.store.list(prefix, { after, first: cfg.page });
    const last = page.at(-1);
    if (!last) {
      return;
    }
    after = last.key;
    const keys = page
      .filter(({ value }) => iswatch(value) && (value.until ?? 0) <= Date.now())
      .map(({ key }) => key);
    // A few at a time, so that a slow address does not hold up all others.
    await Promise.all(
      Array.from({ length: cfg.size }, async (): Promise<void> => {
        for (let key = keys.pop(); key !== undefined && !signal.aborted; key = keys.pop()) {
          await visit(desk, key, signal);
        }
      }),
    );
  }
}

// Tells callers about their tasks, until it is stopped.
export function work(
  desk: Desk,
  { poll = cfg.poll }: Working = {},
): { readonly stop: () => Promise<void> } {
  offered(desk);
  const { log } = desk.opts;
  const over = new AbortController();
  const { signal } = over;
  async function loop(): Promise<void> {
    while (!signal.aborted) {
      try {
        await round(desk, signal);
      } catch (error) {
        log.warn({ err: error }, 'The A2A notifications could not be read');
      }
      await Promise.allSettled([setTimeout(poll, undefined, { signal })]);
    }
  }
  const done = loop();
  return {
    stop: async (): Promise<void> => {
      over.abort();
      await done;
    },
  };
}

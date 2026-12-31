import { newid } from '#src/run/id';
import { BusyError, ValidationError } from '#src/run/error';
import { wait } from '#src/run/scope';
import { deliver, fits, isticket, ticketkey } from '#src/run/topic';
import type { Ticket, Topic } from '#src/run/topic';
import type { Bag } from '#src/tool/exec';
import { parse } from '#src/tool/schema';
import { wakekey } from '#src/worker/jobs';
import { ring } from '#src/worker/hub';
import type { Hub } from '#src/worker/hub';
import { take } from '#src/worker/lease';

const cfg = {
  prefix: 'sent/',
  digits: 15,
  page: 100,
  lease: 30_000,
  tries: 20,
  delay: 50,
} as const;

/** One trigger, once its types no longer matter. */
export type LooseTrigger = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly run: string;
  readonly when?: (data: unknown) => boolean;
  readonly input: (data: unknown) => unknown;
  readonly context?: (data: unknown) => Bag;
};

type Listener = { readonly topic: Topic; readonly on: LooseTrigger };

/** The triggers of an app, by id. */
export type Triggers = Map<string, Listener>;

type Sent = {
  readonly id: string;
  readonly topic: string;
  readonly data?: unknown;
  /** Whether the triggers have queued their runs. */
  readonly queued: boolean;
};

function issent(value: unknown): value is Sent {
  return typeof value === 'object' && value !== null && 'topic' in value && 'queued' in value;
}

// When an event was sent, from its key.
export function sentat(key: string): number {
  return Number(key.slice(cfg.prefix.length, cfg.prefix.length + cfg.digits));
}

// Saves an event for a worker.
export async function send(hub: Hub, topic: Topic, data: unknown): Promise<string> {
  await parse(topic.data, data, topic.id);
  const id = newid();
  const key = `${cfg.prefix}${String(Date.now()).padStart(cfg.digits, '0')}/${id}`;
  await hub.store.set(key, { id, topic: topic.id, data, queued: false } satisfies Sent);
  await ring(hub);
  return id;
}

type Call = { readonly input: unknown; readonly context: Bag | undefined };

function report({ log }: Hub, { on }: Listener, event: Sent, error: unknown): void {
  log.error({ trigger: on.id, event: event.id, err: error }, 'A trigger failed');
}

async function prepare(hub: Hub, listener: Listener, event: Sent): Promise<Call | undefined> {
  const { topic, on } = listener;
  try {
    const data = await parse(topic.data, event.data, topic.id);
    const wanted = on.when?.(data) !== false;
    return wanted ? { input: on.input(data), context: on.context?.(data) } : undefined;
  } catch (error) {
    report(hub, listener, event, error);
    return undefined;
  }
}

// Skips a trigger that is wrong, but rejects if the store fails, so the event is tried again.
async function fire(hub: Hub, listener: Listener, event: Sent): Promise<void> {
  const { on } = listener;
  const call = await prepare(hub, listener, event);
  if (!call) {
    return;
  }
  try {
    // The id keeps an event that is handled again from starting a second run.
    await hub.queue(on.run, call.input, {
      id: `${on.id}/${event.id}`,
      context: call.context,
      keep: 0,
    });
  } catch (error) {
    if (!(error instanceof ValidationError)) {
      throw error;
    }
    report(hub, listener, event, error);
  }
}

// Makes a paused run go on. One that is active looks for events when it pauses.
async function wake({ store, saved, jobs }: Hub, id: string): Promise<void> {
  const { signal } = new AbortController();
  const key = wakekey(id);
  await store.set(key, true);
  for (let tries = 0; tries < cfg.tries; tries += 1) {
    const run = await saved.peek(id);
    if (!run?.job) {
      await store.delete(key);
      return;
    }
    if (run.status !== 'paused' || (await store.get(key)) === undefined) {
      return;
    }
    try {
      await jobs.hold(id, async () => saved.peek(id));
      return;
    } catch (error) {
      if (!(error instanceof BusyError)) {
        throw error;
      }
      await wait(cfg.delay, signal);
    }
  }
  throw new BusyError(id);
}

async function notify(hub: Hub, { topic, data }: Sent): Promise<void> {
  const { store, saved } = hub;
  const list = await store.list(`wait/${encodeURIComponent(topic)}/`);
  const tickets = list
    .map(({ value }) => value)
    .filter((value): value is Ticket => isticket(value));
  for (const ticket of tickets) {
    if (!(await saved.peek(ticket.run))) {
      // The run has ended or was dropped.
      await store.delete(ticketkey(ticket));
    } else if (fits(data, ticket.match)) {
      await deliver(store, ticket, data);
      await wake(hub, ticket.run);
      await store.delete(ticketkey(ticket));
    }
  }
}

async function handle(hub: Hub, key: string): Promise<void> {
  const { store } = hub;
  const { lease } = await take(store, key, cfg.lease);
  if (!lease) {
    return;
  }
  try {
    const event = await store.get(key);
    if (!issent(event)) {
      return;
    }
    if (!event.queued) {
      const listeners = [...hub.triggers.values()].filter(({ topic }) => topic.id === event.topic);
      for (const listener of listeners) {
        await fire(hub, listener, event);
      }
      await store.set(key, { ...event, queued: true });
    }
    await notify(hub, event);
    await store.delete(key);
  } finally {
    await lease.release();
  }
}

// Handles the events that were sent, in order. One that fails is tried again later.
export async function dispatch(hub: Hub): Promise<void> {
  const list = await hub.store.list(cfg.prefix, { first: cfg.page });
  for (const { key } of list) {
    try {
      await handle(hub, key);
    } catch (error) {
      hub.log.error({ event: key, err: error }, 'An event could not be handled');
    }
  }
}

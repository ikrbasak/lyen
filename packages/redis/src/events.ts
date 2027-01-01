import type { Events } from '@lyen/core';
import type { Client, Send, Subscriber } from '#src/client';
import { read, write } from '#src/json';

function ignore(): void {
  // The client connects and subscribes again by itself.
}

export function events(
  client: Client,
  send: Send,
  prefix: string,
): { readonly events: Events; close(): Promise<void> } {
  const state: { line?: Promise<Subscriber> | undefined; closed: boolean } = { closed: false };
  const name = (topic: string): string => `${prefix}:events:${topic}`;

  // Redis lets a connection with subscriptions do nothing else, so they get a separate one.
  async function open(): Promise<Subscriber> {
    const line = client.duplicate();
    line.on('error', ignore);
    try {
      await line.connect();
    } catch (error) {
      state.line = undefined;
      throw error;
    }
    return line;
  }

  const res: Events = {
    publish: async (topic, data) => {
      await send('PUBLISH', name(topic), write(data));
    },
    subscribe: async (topic, fn) => {
      if (state.closed) {
        throw new Error('The events are closed');
      }
      state.line ??= open();
      const line = await state.line;
      // A new function each time, so that the same one can subscribe twice.
      const hear = (message: string): void => {
        queueMicrotask(() => {
          fn(read(message));
        });
      };
      await line.subscribe(name(topic), hear);
      async function end(): Promise<void> {
        if (!state.closed) {
          await line.unsubscribe(name(topic), hear);
        }
      }
      return end;
    },
  };
  async function close(): Promise<void> {
    if (!state.closed) {
      state.closed = true;
      const line = await state.line;
      line?.destroy();
    }
  }
  return { events: res, close };
}

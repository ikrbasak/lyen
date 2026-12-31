import { hash } from 'node:crypto';
import type { Events } from '@lyen/core';
import { read, write } from '#src/json';
import { createLine } from '#src/line';
import type { Pool } from '#src/pool';

// Postgres takes less than 8000 bytes per message, and 63 per name of a channel.
const cfg = { part: 7000, name: 40 } as const;

function name(topic: string): string {
  return `lyen_${hash('sha256', topic).slice(0, cfg.name)}`;
}

// Base64 can be cut anywhere. Each part starts with how many follow, which also
// makes it unique: Postgres drops a message that repeats another in one transaction.
function split(data: unknown): readonly string[] {
  const text = Buffer.from(write(data)).toString('base64');
  const count = Math.max(1, Math.ceil(text.length / cfg.part));
  return [...Array.from({ length: count }).keys()].map((at) => {
    const part = text.slice(at * cfg.part, (at + 1) * cfg.part);
    return `${count - at - 1}:${part}`;
  });
}

// Postgres delivers the parts of one message together, so they only need joining.
function joiner(done: (channel: string, text: string) => void) {
  const parts = new Map<string, string>();
  return (channel: string, payload: string): void => {
    const at = payload.indexOf(':');
    const text = (parts.get(channel) ?? '') + payload.slice(at + 1);
    if (payload.slice(0, at) === '0') {
      parts.delete(channel);
      done(channel, Buffer.from(text, 'base64').toString());
    } else {
      parts.set(channel, text);
    }
  };
}

export function events(pool: Pool): { readonly events: Events; close(): Promise<void> } {
  const topics = new Map<string, Set<{ readonly fn: (data: unknown) => void }>>();
  const join = joiner((channel, text) => {
    for (const { fn } of topics.get(channel) ?? []) {
      queueMicrotask(() => {
        fn(read(text));
      });
    }
  });
  const line = createLine(pool, join);
  const res: Events = {
    publish: async (topic, data) => {
      await pool.query('SELECT pg_notify($1, part) FROM unnest($2::text[]) AS part', [
        name(topic),
        split(data),
      ]);
    },
    subscribe: async (topic, fn) => {
      const channel = name(topic);
      const all = topics.get(channel) ?? new Set();
      const self = { fn };
      async function end(): Promise<void> {
        all.delete(self);
        if (all.size === 0 && topics.get(channel) === all) {
          topics.delete(channel);
          await line.unlisten(channel);
        }
      }
      all.add(self);
      topics.set(channel, all);
      try {
        await line.listen(channel);
      } catch (error) {
        await end();
        throw error;
      }
      return end;
    },
  };
  return { events: res, close: async () => line.close() };
}

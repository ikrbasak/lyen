import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit, mockModel } from '#src/index';
import type { Draft } from '#src/index';
import { log } from '#test/log';

const { agent, tool, start } = createKit<Record<never, never>>();
const about = { name: 'A', description: 'Does a' };
const base = { ...about, model: mockModel([]), instructions: '' };
const app = start({
  agents: {
    order: agent({
      ...base,
      id: 'order',
      output: z.object({
        state: z.enum(['open', 'paid']),
        lines: z.object({ count: z.number() }).array(),
      }),
    }),
    chat: agent({ ...base, id: 'chat' }),
  },
  tools: { plain: tool({ ...about, id: 'p', input: z.string(), needs: [], run: async () => 1 }) },
  log,
});

describe('draft types', () => {
  test('any part can be missing, and a choice can be cut off', () => {
    type Order = Draft<{ state: 'open' | 'paid'; lines: { count: number }[] }>;

    expectTypeOf<Order>().toEqualTypeOf<{
      readonly state?: string;
      readonly lines?: readonly { readonly count?: number }[];
    }>();
    expectTypeOf(app.stream('order', 'a').drafts()).toEqualTypeOf<AsyncIterable<Order>>();
    expectTypeOf<Draft<{ at: Date }>>().toEqualTypeOf<{ readonly at?: unknown }>();
  });

  test('a text and a plain tool have no drafts', () => {
    expectTypeOf(app.stream('chat', 'a').drafts()).toEqualTypeOf<AsyncIterable<never>>();
    expectTypeOf(app.stream('plain', 'a').drafts()).toEqualTypeOf<AsyncIterable<never>>();
  });
});

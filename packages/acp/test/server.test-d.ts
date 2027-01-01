import { createKit, createMemory, mockModel } from '@lyen/core';
import type { Logger, Store } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createServer } from '#src/index';
import type { Server } from '#src/index';

type Deps = { folder: string; db: number };

declare const log: Logger;
declare const store: Store;
const { agent, tool, start } = createKit<Deps>();
const about = { description: 'Does it', model: mockModel([]), instructions: 'Help.' };
const open = agent({ ...about, id: 'open', name: 'Open' });
const own = agent({ ...about, id: 'own', name: 'Own', needs: ['folder', 'db'] });
const count = tool({
  id: 'count',
  name: 'Count',
  description: 'Counts',
  input: z.number(),
  needs: [],
  run: async (): Promise<number> => 1,
});
const app = start({
  agents: { open, own },
  tools: { count },
  context: ['folder'],
  deps: { db: 1 },
  log,
});
const opts = {
  id: 'desk',
  name: 'Desk',
  description: 'Helps',
  store,
  memory: createMemory({ store }),
  log,
};

describe('server types', () => {
  test('asks for the context that the agent needs, and no more', () => {
    expectTypeOf(createServer(app, 'open', opts)).toEqualTypeOf<Server>();
    expectTypeOf(
      createServer(app, 'own', { ...opts, context: ({ cwd }) => ({ folder: cwd }) }),
    ).toEqualTypeOf<Server>();

    // @ts-expect-error the context is missing
    createServer(app, 'own', opts);
    // @ts-expect-error the folder has another type
    createServer(app, 'own', { ...opts, context: () => ({ folder: 1 }) });
    // @ts-expect-error this agent needs no context
    createServer(app, 'open', { ...opts, context: () => ({ folder: 'a' }) });
  });

  test('offers only what can talk and remember', () => {
    expectTypeOf(createServer(app, 'open', opts).serve).returns.toEqualTypeOf<Promise<void>>();

    // @ts-expect-error the app has no such agent
    createServer(app, 'missing', opts);
    // @ts-expect-error a tool that takes a number cannot read a message
    createServer(app, 'count', opts);
    // @ts-expect-error the memory is missing
    createServer(app, 'open', { ...opts, memory: undefined });
  });

  test('knows how tools can look', () => {
    const server = createServer(app, 'open', { ...opts, look: () => ({ kind: 'edit' }) });

    expectTypeOf(server).toEqualTypeOf<Server>();

    // @ts-expect-error there is no such kind
    createServer(app, 'open', { ...opts, look: () => ({ kind: 'write' }) });
    // @ts-expect-error the output is missing
    void createServer(app, 'open', opts).serve({ input: process.stdin });
    void createServer(app, 'open', opts).serve({ input: process.stdin, output: process.stdout });
  });
});

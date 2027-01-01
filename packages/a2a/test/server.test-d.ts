import { createKit, mockModel } from '@lyen/core';
import type { Logger, Store } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import type { Data } from '#src/data';
import { createServer } from '#src/index';
import type { Server } from '#src/index';

type Deps = { user: string; db: number };

declare const log: Logger;
declare const store: Store;
declare const request: Request;
const { agent, tool, start } = createKit<Deps>();
const about = { description: 'Does it', model: mockModel([]), instructions: 'Help.' };
const open = agent({ ...about, id: 'open', name: 'Open' });
const own = agent({ ...about, id: 'own', name: 'Own', needs: ['user', 'db'] });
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
  context: ['user'],
  deps: { db: 1 },
  log,
});
const opts = {
  id: 'desk',
  name: 'Desk',
  description: 'Helps',
  url: 'https://shop.example/a2a',
  store,
  log,
};

describe('server types', () => {
  test('asks for the context that the agent needs, and no more', () => {
    const server = createServer(app, 'own', opts);

    expectTypeOf(createServer(app, 'open', opts)).toEqualTypeOf<Server>();
    expectTypeOf(server).toEqualTypeOf<Server<{ user: string }>>();

    void createServer(app, 'open', opts).fetch(request, { caller: 'ada' });
    void server.fetch(request, { caller: 'ada', context: { user: 'Ada' } });

    // @ts-expect-error the user is missing
    void server.fetch(request, { caller: 'ada' });
    // @ts-expect-error the user has another type
    void server.fetch(request, { caller: 'ada', context: { user: 1 } });
    // @ts-expect-error who sends the request is missing
    void server.fetch(request, { context: { user: 'Ada' } });
    // @ts-expect-error who sends the request is missing
    void createServer(app, 'open', opts).fetch(request);
  });

  test('offers only what can talk', () => {
    expectTypeOf(createServer(app, 'open', opts).card).toEqualTypeOf<Data>();

    // @ts-expect-error the app has no such agent
    createServer(app, 'missing', opts);
    // @ts-expect-error a tool that takes a number cannot read a message
    createServer(app, 'count', opts);
    // @ts-expect-error the store is missing
    createServer(app, 'open', { ...opts, store: undefined });
  });
});

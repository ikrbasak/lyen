import { createKit } from '@lyen/core';
import type { Logger, Store } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createServer } from '#src/index';
import type { Server } from '#src/index';

type Deps = { user: string; region: string; db: number };

declare const log: Logger;
declare const store: Store;
declare const request: Request;
const { tool, start } = createKit<Deps>();
const about = { description: 'Does it', input: z.object({}), run: async (): Promise<number> => 1 };
const free = tool({ ...about, id: 'free', name: 'Free', needs: ['db'] });
const mine = tool({ ...about, id: 'mine', name: 'Mine', needs: ['user'] });
const near = tool({ ...about, id: 'near', name: 'Near', needs: ['region', 'db'] });
const other = tool({ ...about, id: 'other', name: 'Other', needs: [], input: z.string() });
const app = start({
  tools: { free, mine, near },
  context: ['user', 'region'],
  deps: { db: 1 },
  log,
});
const opts = { id: 'shop', name: 'Shop', description: 'Orders', log };

describe('server types', () => {
  test('asks for the context that the offered tools need, and no more', () => {
    const open = createServer(app, { ...opts, tools: { free } });
    const own = createServer(app, { ...opts, tools: { free, mine } });
    const all = createServer(app, {
      ...opts,
      prompts: { mine },
      resources: { near: { tool: near, uri: 'shop://near' } },
    });

    expectTypeOf(own).toEqualTypeOf<Server<{ user: string }>>();
    expectTypeOf(all).toEqualTypeOf<Server<{ user: string; region: string }>>();

    void open.fetch(request);
    void own.fetch(request, { context: { user: 'Ada' }, caller: 'ada' });
    void own.stdio({ context: { user: 'Ada' } });

    // @ts-expect-error the user is missing
    void own.fetch(request);
    // @ts-expect-error the user is missing
    void own.stdio();
    // @ts-expect-error the user has another type
    void own.fetch(request, { context: { user: 1 } });
  });

  test('offers only tools of the app, under their names', () => {
    expectTypeOf(createServer(app, { ...opts, tools: { free } })).toEqualTypeOf<Server>();

    // @ts-expect-error the app has no such tool
    createServer(app, { ...opts, tools: { other } });
    // @ts-expect-error this name belongs to another tool
    createServer(app, { ...opts, tools: { free: other } });
    // @ts-expect-error the app has no such tool
    createServer(app, { ...opts, tools: { free, missing: free } });
    // @ts-expect-error a description is required
    createServer(app, { id: 'a', name: 'a', log, tools: { free } });
  });

  test('asks only for tools that it offers', () => {
    const ask = { tools: ['free' as const], key: 'k', store };

    expectTypeOf(createServer(app, { ...opts, tools: { free }, ask })).toEqualTypeOf<Server>();

    // @ts-expect-error `mine` is not offered
    createServer(app, { ...opts, tools: { free }, ask: { tools: ['mine'], key: 'k', store } });
    // @ts-expect-error the key is missing
    createServer(app, { ...opts, tools: { free }, ask: { tools: ['free'], store } });
  });
});

import { createKit } from '@lyen/core';
import type { Logger } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createClient } from '#src/index';
import type { Client, RemoteTool, Result } from '#src/index';

declare const log: Logger;
declare const shop: Client;
const about = { id: 'shop', name: 'Shop', description: 'Orders', log };

describe('client types', () => {
  test('needs a server, and names', () => {
    expectTypeOf(
      createClient({ ...about, server: { url: 'https://a.b' } }),
    ).toEqualTypeOf<Client>();

    // @ts-expect-error there is no server
    createClient(about);
    // @ts-expect-error a server is either remote or local
    createClient({ ...about, server: { args: [] } });
    // @ts-expect-error a description is required
    createClient({ id: 'a', name: 'a', log, server: { url: 'https://a.b' } });
  });

  test('makes the user choose about approval', () => {
    expectTypeOf(shop.tools({ approve: true })).resolves.toEqualTypeOf<
      Readonly<Record<string, RemoteTool>>
    >();

    // @ts-expect-error approve is missing
    void shop.tools({});
    void shop.tools({ approve: ({ tool }) => tool.hints.readonly !== true });
  });

  test('gives the type of the output, or a plain result', () => {
    expectTypeOf(shop.call('add', {})).resolves.toEqualTypeOf<Result>();

    const output = z.object({ sum: z.number() });

    expectTypeOf(shop.call('add', {}, { output })).resolves.toEqualTypeOf<{ sum: number }>();

    // @ts-expect-error the input must be an object
    void shop.call('add', 'x');
  });

  test('is a dependency like any other', () => {
    const { tool, start } = createKit<{ shop: Client; other: string }>();
    const add = tool({
      id: 'add',
      name: 'Add',
      description: 'Adds',
      input: z.object({ left: z.number() }),
      needs: ['shop'],
      run: async ({ input, deps, ...ctx }) => deps.shop.call('add', input, ctx),
    });
    const app = start({ tools: { add }, deps: { shop }, log });

    expectTypeOf(app.run('add', { left: 1 })).resolves.toEqualTypeOf<Result>();

    // @ts-expect-error the client is missing
    start({ tools: { add }, deps: {}, log });
  });
});

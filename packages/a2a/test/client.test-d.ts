import { createKit } from '@lyen/core';
import type { Logger } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createClient } from '#src/index';
import type { AgentTool, Client, Result } from '#src/index';

declare const log: Logger;
declare const travel: Client;
const about = { id: 'travel', name: 'Travel', description: 'Trips', log };

describe('client types', () => {
  test('needs an address, and names', () => {
    expectTypeOf(createClient({ ...about, url: 'https://a.b' })).toEqualTypeOf<Client>();

    // @ts-expect-error there is no address
    createClient(about);
    // @ts-expect-error a description is required
    createClient({ id: 'a', name: 'a', log, url: 'https://a.b' });
  });

  test('makes the user choose about approval', () => {
    expectTypeOf(travel.tool({ approve: true })).toEqualTypeOf<AgentTool>();

    // @ts-expect-error approve is missing
    travel.tool({});
    travel.tool({ approve: ({ input }) => input.prompt.includes('buy') });
  });

  test('runs as a tool of an app, with a prompt', () => {
    const { start } = createKit();
    const app = start({ tools: { travel: travel.tool({ approve: false }) }, log });

    expectTypeOf(app.run('travel', { prompt: 'Rome' })).resolves.toEqualTypeOf<Result>();

    // @ts-expect-error the prompt is missing
    void app.run('travel', {});
  });

  test('is a dependency like any other', () => {
    const { tool, start } = createKit<{ travel: Client }>();
    const trip = tool({
      id: 'trip',
      name: 'Trip',
      description: 'Plans a trip',
      input: z.object({ city: z.string() }),
      needs: ['travel'],
      run: async ({ input, deps, ...ctx }) => deps.travel.send(`A trip to ${input.city}`, ctx),
    });

    expectTypeOf(
      start({ tools: { trip }, deps: { travel }, log }).run('trip', { city: 'Rome' }),
    ).resolves.toEqualTypeOf<Result>();

    // @ts-expect-error the client is missing
    start({ tools: { trip }, deps: {}, log });
  });
});

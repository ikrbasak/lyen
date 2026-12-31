import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import {
  createCache,
  createEvents,
  createKit,
  createMemory,
  createStore,
  createVectors,
  mockModel,
} from '#src/index';
import type { Store } from '#src/index';
import { log } from '#test/log';

const { agent, tool, start } = createKit<Record<never, never>>();
const embedder = { id: 'none', embed: async (): Promise<readonly number[][]> => [] };
const about = { description: 'Helps', instructions: 'Help.', model: mockModel([]) };

async function down(): Promise<never> {
  throw new Error('connect ECONNREFUSED');
}

async function hang(): Promise<never> {
  return Promise.withResolvers<never>().promise;
}

function crash(): never {
  throw new Error('Wrong');
}

async function lose(): Promise<void> {
  // The message never arrives.
}

function broken(): Store {
  return { ...createStore(), get: down };
}

describe('ready and health', () => {
  test('an app in memory is ready and healthy', async () => {
    const app = start({ log });

    expect([await app.ready()]).toStrictEqual([true]);
    await expect(app.health()).resolves.toMatchObject({
      ok: true,
      checks: [
        { id: 'store', ok: true, needed: true },
        { id: 'cache', ok: true, needed: false },
      ],
    });
  });

  test('every connection is checked, also the memory of a nested agent', async () => {
    const memory = createMemory({
      store: createStore(),
      recall: { embedder, vectors: createVectors() },
    });
    const helper = agent({ ...about, id: 'helper', name: 'Helper', memory });
    const twin = agent({ ...about, id: 'twin', name: 'Twin', memory });
    const chat = agent({ ...about, id: 'chat', name: 'Chat', tools: { helper, twin } });
    const db = vi.fn<(signal: AbortSignal) => Promise<number>>(async () => 1);
    const app = start({ agents: { chat }, events: createEvents(), checks: { db }, log });
    const { ok, checks } = await app.health();

    expect(checks.map(({ id }) => id)).toStrictEqual([
      'store',
      'cache',
      'events',
      'memory/helper',
      'db',
    ]);
    expect([ok]).toStrictEqual([true]);
    expect(db).toHaveBeenCalledTimes(1);
  });

  test('an app without its cache or events is ready, but not healthy', async () => {
    const cache = { ...createCache(), get: down };
    const events = { ...createEvents(), publish: lose };
    const app = start({ cache, events, log });

    expect([await app.ready()]).toStrictEqual([true]);
    await expect(app.health({ timeout: 20 })).resolves.toMatchObject({
      ok: false,
      checks: [
        { id: 'store', ok: true },
        { id: 'cache', ok: false, error: 'connect ECONNREFUSED' },
        { id: 'events', ok: false, error: 'No answer within 20 ms' },
      ],
    });
  });

  test.each([
    ['the store fails', { store: broken() }],
    ['a check of your own fails', { checks: { db: down } }],
    ['a check throws at once', { checks: { db: crash } }],
    ['a check does not answer', { checks: { db: hang } }],
    [
      'the memory of an agent fails',
      {
        agents: {
          chat: agent({
            ...about,
            id: 'chat',
            name: 'Chat',
            memory: createMemory({ store: broken() }),
          }),
        },
      },
    ],
  ])('it is not ready when %s', async (_name, opts) => {
    const app = start({ ...opts, log });

    expect([await app.ready({ timeout: 20 })]).toStrictEqual([false]);
  });

  test('a tool of the app can have any of these names', async () => {
    const health = tool({
      id: 'health',
      name: 'Health',
      description: 'Checks',
      input: z.string(),
      needs: [],
      run: async () => 'ok',
    });

    await expect(start({ tools: { health }, log }).run('health', 'a')).resolves.toBe('ok');
  });
});

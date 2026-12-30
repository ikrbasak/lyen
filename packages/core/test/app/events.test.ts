import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import {
  NotFoundError,
  StoppedError,
  createEvents,
  createKit,
  createStore,
  mockModel,
} from '#src/index';
import type { Events } from '#src/index';
import { log } from '#test/log';

type Deps = { hook: (signal: AbortSignal) => Promise<string> };

const { tool, agent, start } = createKit<Deps>();
const work = tool({
  id: 'work',
  name: 'Work',
  description: 'Works',
  input: z.string(),
  needs: ['hook'],
  run: async ({ deps, signal }) => deps.hook(signal),
});
const call = [{ name: 'work', input: 'a' }];

async function forever(signal: AbortSignal): Promise<string> {
  const { promise, reject } = Promise.withResolvers<string>();
  signal.addEventListener('abort', () => {
    reject(signal.reason);
  });
  return promise;
}

async function down(): Promise<never> {
  throw new Error('events are down');
}

const failing: Events = { publish: down, subscribe: down };

describe('events between processes', () => {
  test('a nudge reaches a run in another process', async () => {
    const shared = { store: createStore(), events: createEvents(), log };
    const other = start(shared);
    const model = mockModel([call, 'Done']);
    const chat = agent({
      id: 'chat',
      name: 'Chat',
      description: 'Chats',
      model,
      instructions: '',
      tools: { work },
    });
    const app = start({
      ...shared,
      agents: { chat },
      deps: {
        hook: async () => {
          await other.nudge('one', 'Hurry');
          return 'ok';
        },
      },
    });
    await app.run('chat', 'Go', { id: 'one' });

    expect(model.requests[1]?.messages.at(-1)?.content).toBe('Hurry');
  });

  test('a stop reaches a run in another process and waits for its end', async () => {
    const shared = { store: createStore(), events: createEvents(), log };
    const other = start(shared);
    const began = Promise.withResolvers<boolean>();
    const app = start({
      ...shared,
      tools: { work },
      deps: {
        hook: async (signal) => {
          began.resolve(true);
          return forever(signal);
        },
      },
    });
    const run = Promise.allSettled([app.run('work', 'a', { id: 'one' })]);
    await began.promise;
    await other.stop('one');

    await expect(run).resolves.toMatchObject([{ reason: new StoppedError('one') }]);
    await expect(other.stop('one')).rejects.toBeInstanceOf(NotFoundError);
  });

  test('events that fail do not stop a run', async () => {
    const app = start({
      tools: { work },
      deps: { hook: async () => 'ok' },
      events: failing,
      log,
    });

    await expect(app.run('work', 'a')).resolves.toBe('ok');
  });

  test('a closed subscription gets nothing more', async () => {
    const events = createEvents();
    const seen: unknown[] = [];
    const close = await events.subscribe('a', (data) => {
      seen.push(data);
    });
    await events.publish('a', 1);
    await events.publish('b', 2);
    await close();
    await events.publish('a', 3);

    expect(seen).toStrictEqual([1]);
  });
});

import { describe, expectTypeOf, test, vi } from 'vitest';
import { z } from 'zod';
import { createKit, mockModel } from '#src/index';
import { log } from '#test/log';

type Deps = { db: { find(id: string): string }; redis: { get(key: string): string } };

declare const db: Deps['db'];
declare const redis: Deps['redis'];

const { agent, guard, skill, start, tool } = createKit<Deps>();
const about = { id: 'a', name: 'A', description: 'A', instructions: '' } as const;
const model = mockModel([]);
const check = vi.fn<() => undefined>();
const user = tool({
  ...about,
  input: z.string(),
  needs: ['db'],
  run: async ({ input, deps }) => deps.db.find(input),
});

describe('things written inline', () => {
  test('an agent needs only what it uses', () => {
    const plain = start({ agents: { chat: agent({ ...about, model }) }, log });
    const app = start({
      agents: { chat: agent({ ...about, model, tools: { user } }) },
      deps: { db },
      log,
    });

    expectTypeOf(plain.run('chat', '')).resolves.toHaveProperty('text').toEqualTypeOf<string>();
    expectTypeOf(app.run('chat', '')).resolves.toHaveProperty('data').toEqualTypeOf<string>();
  });

  test('a missing or needless dep is still an error', () => {
    const chat = { chat: agent({ ...about, model, tools: { user } }) };

    // @ts-expect-error the tool needs db
    expectTypeOf(start({ agents: chat, log })).toHaveProperty('run');
    expectTypeOf(
      // @ts-expect-error the tool needs db
      start({ agents: { chat: agent({ ...about, model, tools: { user } }) }, log }),
    ).toHaveProperty('run');
    expectTypeOf(
      start({
        agents: { chat: agent({ ...about, model, tools: { user } }) },
        // @ts-expect-error nothing needs redis
        deps: { db, redis },
        log,
      }),
    ).toHaveProperty('run');
  });

  test('its own needs, a subagent, a skill and a guard count, and nothing else', () => {
    const boss = agent({
      ...about,
      model,
      tools: { helper: agent({ ...about, model }) },
      skills: { know: skill({ ...about, tools: { user } }) },
      guards: [guard({ ...about, on: ['input'], needs: ['redis'], check })],
    });
    const plain = agent({
      ...about,
      model,
      tools: { helper: agent({ ...about, model }) },
      skills: { know: skill({ ...about }) },
    });
    const own = start({
      agents: {
        chat: agent({
          ...about,
          model,
          needs: ['redis'],
          instructions: ({ deps }) => deps.redis.get('a'),
        }),
      },
      deps: { redis },
      log,
    });

    expectTypeOf(boss.needs).toEqualTypeOf<readonly ('db' | 'redis')[]>();
    expectTypeOf(plain.needs).toEqualTypeOf<readonly never[]>();
    expectTypeOf(own.run('chat', '')).resolves.toHaveProperty('text').toEqualTypeOf<string>();
  });
});

import { type } from 'arktype';
import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit, mockModel } from '#src/index';
import type { Reply } from '#src/index';
import { log } from '#test/log';

type Db = { find(id: string): Promise<{ name: string }> };
type Deps = { db: Db; mail: { send(to: string): Promise<void> }; clock: { now(): number } };

declare const db: Db;
declare const mail: Deps['mail'];

const { tool, agent, start } = createKit<Deps>();
const model = mockModel([]);
const user = tool({
  id: 'user',
  name: 'user',
  description: 'user',
  input: z.object({ id: z.string() }),
  needs: ['db'],
  run: async ({ input, deps }) => deps.db.find(input.id),
});
const send = tool({
  id: 'send',
  name: 'send',
  description: 'send',
  input: z.string(),
  needs: ['mail'],
  run: async ({ input, deps }) => deps.mail.send(input),
});

describe('agent types', () => {
  test('an agent needs what its tools need', () => {
    const support = agent({
      id: 'support',
      name: 'support',
      description: 'support',
      model,
      instructions: '',
      tools: { user },
    });

    expectTypeOf(support.needs).toEqualTypeOf<readonly 'db'[]>();

    const app = start({ agents: { support }, deps: { db }, log });

    expectTypeOf(app.run('support', 'Hi')).toEqualTypeOf<Promise<Reply<string>>>();
  });

  test('needs reach start through a subagent', () => {
    const writer = agent({
      id: 'writer',
      name: 'writer',
      description: 'writer',
      model,
      instructions: '',
      tools: { send },
    });
    const boss = agent({
      id: 'boss',
      name: 'boss',
      description: 'boss',
      model,
      instructions: '',
      tools: { user, writer },
    });

    expectTypeOf(boss.needs).toEqualTypeOf<readonly ('db' | 'mail')[]>();

    start({ agents: { boss }, deps: { db, mail }, log });
    // @ts-expect-error mail is missing, two levels down
    start({ agents: { boss }, deps: { db }, log });
  });

  test('an agent without tools needs nothing', () => {
    const chat = agent({
      id: 'chat',
      name: 'chat',
      description: 'chat',
      model,
      instructions: 'Hi',
    });

    expectTypeOf(chat.needs).toEqualTypeOf<readonly never[]>();

    start({ agents: { chat }, log });
  });

  test('its own functions get only its own needs', () => {
    const timed = agent({
      id: 'timed',
      name: 'timed',
      description: 'timed',
      model,
      needs: ['clock'],
      tools: { user },
      instructions: ({ deps }) => {
        expectTypeOf(deps).toEqualTypeOf<Pick<Deps, 'clock'>>();

        return `It is ${deps.clock.now()}`;
      },
    });

    expectTypeOf(timed.needs).toEqualTypeOf<readonly ('db' | 'clock')[]>();
  });

  test('output types the data', () => {
    const zod = agent({
      id: 'a',
      name: 'a',
      description: 'a',
      model,
      instructions: '',
      output: z.object({ age: z.number() }),
    });
    const ark = agent({
      id: 'b',
      name: 'b',
      description: 'b',
      model,
      instructions: '',
      output: type({ age: 'number' }),
    });
    const app = start({ agents: { zod, ark }, log });

    expectTypeOf(app.run('zod', '')).toEqualTypeOf<Promise<Reply<{ age: number }>>>();
    expectTypeOf(app.run('ark', '')).toEqualTypeOf<Promise<Reply<{ age: number }>>>();
  });

  test('a prompt must be a text or messages', () => {
    const chat = agent({ id: 'chat', name: 'chat', description: 'chat', model, instructions: '' });
    const app = start({ agents: { chat }, log });

    expectTypeOf(app.run('chat', { prompt: 'Hi', thread: 't1' })).resolves.toHaveProperty('text');

    // @ts-expect-error a number is not a prompt
    void app.run('chat', 1);
  });
});

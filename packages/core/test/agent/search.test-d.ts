import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit, mockModel } from '#src/index';

type Deps = { db: string };

const { tool, agent } = createKit<Deps>();
const user = tool({
  id: 'user',
  name: 'User',
  description: 'Finds a user',
  input: z.string(),
  needs: ['db'],
  run: async () => 1,
});
const base = {
  id: 'chat',
  name: 'Chat',
  description: 'Chats',
  model: mockModel([]),
  instructions: '',
} as const;

describe('search types', () => {
  test('the needs of tools that are not shown still count', () => {
    const chat = agent({ ...base, tools: { user, person: user }, search: { always: ['user'] } });

    expectTypeOf(chat.needs).toEqualTypeOf<readonly 'db'[]>();
    expectTypeOf(agent({ ...base, tools: { user }, search: true }).needs).toEqualTypeOf<
      readonly 'db'[]
    >();
  });

  test('only a tool of the agent can always be shown', () => {
    agent({
      ...base,
      tools: { user },
      // @ts-expect-error there is no tool named "usr"
      search: { always: ['usr'] },
    });
    agent({
      ...base,
      // @ts-expect-error the agent has no tools
      search: { always: ['user'] },
    });

    expectTypeOf(agent).toBeFunction();
  });
});

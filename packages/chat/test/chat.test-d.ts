import { createEvents, createKit, createMemory, createStore, mockModel } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createChat, slack } from '#src/index';
import type { Chat, Incoming, Platform, Received, View } from '#src/index';
import { log } from '#test/log';

type Deps = { readonly customer: { readonly id: string }; readonly db: { readonly url: string } };

const { agent, tool, start } = createKit<Deps>();
const store = createStore();
const about = {
  name: 'Helper',
  description: 'Helps',
  instructions: '',
  model: mockModel([]),
  memory: createMemory({ store }),
  tools: {},
} as const;
const plain = agent({ ...about, id: 'plain' });
const own = agent({ ...about, id: 'own', needs: ['customer', 'db'] });
const add = tool({
  id: 'add',
  name: 'Add',
  description: 'Adds',
  input: z.number(),
  needs: [],
  run: async ({ input }) => input + 1,
});
const app = start({
  agents: { plain, own },
  tools: { add },
  context: ['customer'],
  deps: { db: { url: '' } },
  store,
  events: createEvents(),
  log,
});
const platform = slack({ token: 't', secret: 's', bot: 'b' });
const opts = {
  id: 'team',
  name: 'Team',
  description: 'Talks',
  platform,
  store,
  log,
  allow: (): boolean => false,
} as const;

function context({ author }: Incoming): Pick<Deps, 'customer'> {
  return { customer: { id: author.id } };
}

describe('the types of a chat', () => {
  test('an agent without context needs none', () => {
    expectTypeOf(createChat(app, 'plain', opts)).toEqualTypeOf<Chat>();

    // @ts-expect-error -- it would be ignored
    createChat(app, 'plain', { ...opts, context: () => ({ customer: { id: '1' } }) });
  });

  test('an agent with context gets exactly that', () => {
    expectTypeOf(createChat(app, 'own', { ...opts, context })).toEqualTypeOf<Chat>();

    // @ts-expect-error -- the customer is missing
    createChat(app, 'own', opts);
    // @ts-expect-error -- a customer has an id
    createChat(app, 'own', { ...opts, context: () => ({ customer: {} }) });
  });

  test('only agents can talk, and someone decides who may approve', () => {
    // @ts-expect-error -- a tool holds no conversation
    createChat(app, 'add', opts);
    // @ts-expect-error -- there is no such agent
    createChat(app, 'nobody', opts);
    const { allow, ...rest } = opts;

    expectTypeOf(allow).returns.toBeBoolean();

    // @ts-expect-error -- `allow` has no default
    createChat(app, 'plain', rest);
  });

  test('a platform of your own needs two functions', () => {
    const mine = {
      limit: 100,
      pace: 1000,
      receive: async (): Promise<Received> => ({ list: [] }),
      send: async (): Promise<string> => 'id',
    } satisfies Platform;

    expectTypeOf(mine).toExtend<Platform>();
    expectTypeOf<View['choices']>().toExtend<readonly unknown[] | undefined>();
  });
});

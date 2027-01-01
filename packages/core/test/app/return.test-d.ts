import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit, mockModel } from '#src/index';
import type { Agent, App, Tool, Workflow } from '#src/index';
import { log } from '#test/log';

type Deps = { db: { find: (id: string) => Promise<number> }; user: string };

const { tool, agent, workflow, start } = createKit<Deps>();
const input = z.string();
const db: Deps['db'] = { find: async () => 1 };
const find = tool({
  id: 'find',
  name: 'Find',
  description: 'Finds an order',
  input,
  needs: ['db', 'user'],
  run: async ({ input: id, deps }) => deps.db.find(id + deps.user),
});
const bot = agent({
  id: 'bot',
  name: 'Bot',
  description: 'Helps',
  instructions: '',
  model: mockModel([]),
  tools: { find },
});
const flow = workflow({ id: 'flow', name: 'Flow', description: 'Finds', input }).step(find);

type Find = Tool<Deps, 'db' | 'user', typeof input, number>;
type Bot = Agent<Deps, 'db' | 'user', string>;
type Flow = Workflow<Deps, 'db' | 'user', typeof input, number>;
type Late = Pick<Deps, 'user'>;

// Named types, because the compiler looks into these, and not into an `App<...>` written here.
type Tools = App<{ find: Find }, Late>;
type Agents = App<{ readonly bot: Bot }, Late>;
type All = App<{ find: Find; bot: Bot; flow: Flow }, Late>;

function tools(): Tools {
  return start({ tools: { find }, deps: { db }, context: ['user'], log });
}

function agents(): Agents {
  return start({ agents: { bot }, deps: { db }, context: ['user'], log });
}

function all(): All {
  const own = { tools: { find }, agents: { bot }, workflows: { flow } };
  return start({ ...own, deps: { db }, context: ['user'], log });
}

function missing(): Tools {
  // @ts-expect-error find needs db
  return start({ tools: { find }, context: ['user'], log });
}

function other(): All {
  // @ts-expect-error there is no bot and no flow
  return start({ tools: { find }, deps: { db }, context: ['user'], log });
}

function twice(): Tools {
  // @ts-expect-error a name can be used in one group only
  return start({ tools: { find }, agents: { find: bot }, deps: { db }, context: ['user'], log });
}

describe('a function that returns an app', () => {
  test('can return it directly', () => {
    const more = { context: { user: 'ada' } };

    expectTypeOf(tools().run('find', '1', more)).resolves.toEqualTypeOf<number>();
    expectTypeOf(agents().run('bot', '1', more)).resolves.toHaveProperty('text');
    expectTypeOf(all().run('flow', '1', more)).resolves.toEqualTypeOf<number>();
  });

  test('is still checked', () => {
    expectTypeOf(missing).returns.toEqualTypeOf<Tools>();
    expectTypeOf(other).returns.toEqualTypeOf<All>();
    expectTypeOf(twice).returns.toEqualTypeOf<Tools>();
  });
});

import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit, mockModel } from '#src/index';
import { log } from '#test/log';

type Db = { find(id: string): Promise<{ name: string }> };
type Redis = { get(key: string): Promise<string | null> };
type Mail = { send(to: string): Promise<void> };
type Deps = { db: Db; redis: Redis; mail: Mail };

declare const db: Db;
declare const redis: Redis;
declare const mail: Mail;

const { tool, start } = createKit<Deps>();

const user = tool({
  id: 'get-user',
  name: 'get-user',
  description: 'get-user',
  input: z.object({ id: z.string().transform(Number) }),
  needs: ['db'],
  run: async ({ deps }) => deps.db.find('1'),
});
const cache = tool({
  id: 'get-cache',
  name: 'get-cache',
  description: 'get-cache',
  input: z.object({ key: z.string() }),
  needs: ['redis'],
  run: async ({ input, deps }) => deps.redis.get(input.key),
});
const echo = tool({
  id: 'echo',
  name: 'echo',
  description: 'echo',
  input: z.string(),
  needs: [],
  run: async ({ input }) => input,
});

describe('start types', () => {
  test('start passes with exactly the union of needs', () => {
    const app = start({ tools: { user, cache, echo }, deps: { db, redis }, log });

    expectTypeOf(app.run).toBeFunction();
  });

  test('start fails when a needed dep is missing', () => {
    // @ts-expect-error cache needs redis
    const app = start({ tools: { user, cache }, deps: { db }, log });

    expectTypeOf(app.run).toBeFunction();
  });

  test('start fails when a dep has the wrong type', () => {
    // @ts-expect-error redis is not a Db
    const app = start({ tools: { user }, deps: { db: redis }, log });

    expectTypeOf(app.run).toBeFunction();
  });

  test('start fails when an unneeded dep is passed', () => {
    // @ts-expect-error no tool needs mail
    const app = start({ tools: { user }, deps: { db, mail }, log });

    expectTypeOf(app.run).toBeFunction();
  });

  test('tools without needs take empty deps', () => {
    const app = start({ tools: { echo }, log });

    expectTypeOf(app.run).toBeFunction();
  });

  test('a tool from a kit with other deps fails', () => {
    const other = createKit<{ queue: Mail }>().tool({
      id: 'push',
      name: 'push',
      description: 'push',
      input: z.string(),
      needs: ['queue'],
      run: async () => 'ok',
    });
    // @ts-expect-error queue is not a key of Deps
    const app = start({ tools: { other }, log });

    expectTypeOf(app.run).toBeFunction();
  });

  test("run takes the schema's input type and returns the tool's data", () => {
    const app = start({ tools: { user, cache }, deps: { db, redis }, log });

    expectTypeOf(app.run('user', { id: '1' })).toEqualTypeOf<Promise<{ name: string }>>();
    expectTypeOf(app.run('cache', { key: 'a' })).toEqualTypeOf<Promise<string | null>>();

    // @ts-expect-error id is a string before the schema transforms it
    void app.run('user', { id: 1 });
    // @ts-expect-error input of another tool
    void app.run('user', { key: 'a' });
    // @ts-expect-error tools are run by key, not by id
    void app.run('get-user', { id: '1' });
  });

  test('each kind has its own place, and they run by name', () => {
    const { agent, workflow } = createKit<Deps>();
    const chat = agent({
      id: 'chat',
      name: 'chat',
      description: 'chat',
      model: mockModel([]),
      instructions: '',
      tools: { user },
    });
    const flow = workflow({
      id: 'flow',
      name: 'flow',
      description: 'flow',
      input: z.object({ key: z.string() }),
    }).step(cache);
    const app = start({
      agents: { chat },
      workflows: { flow },
      tools: { echo },
      deps: { db, redis },
      log,
    });

    expectTypeOf(app.run('chat', '')).resolves.toHaveProperty('text');
    expectTypeOf(app.run('flow', { key: '' })).toEqualTypeOf<Promise<string | null>>();
    expectTypeOf(app.run('echo', '')).toEqualTypeOf<Promise<string>>();
    // @ts-expect-error the agent needs db
    expectTypeOf(start({ agents: { chat }, log })).toHaveProperty('run');
    // @ts-expect-error a tool is not an agent
    expectTypeOf(start({ agents: { echo }, log })).toHaveProperty('run');
    // @ts-expect-error a tool is not a workflow
    expectTypeOf(start({ workflows: { echo }, log })).toHaveProperty('run');

    const twice = { workflows: { echo: flow }, tools: { echo }, deps: { redis }, log };

    // @ts-expect-error the name is used twice
    expectTypeOf(start(twice)).toHaveProperty('run');
  });

  test('a logger is required', () => {
    // @ts-expect-error log is missing
    expectTypeOf(start({ tools: { echo } })).toHaveProperty('run');
  });
});

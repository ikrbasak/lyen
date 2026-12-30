import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createKit } from '#src/index';
import { log } from '#test/log';
import { paused } from '#test/pause';

type Deps = { db: { find(id: number): string }; redis: { get(key: string): string } };

const db: Deps['db'] = { find: (id) => `user ${id}` };
const redis: Deps['redis'] = { get: (key) => `value ${key}` };
const { tool, start } = createKit<Deps>();

const user = tool({
  id: 'get-user',
  name: 'get-user',
  description: 'get-user',
  input: z.object({ id: z.string().transform(Number) }),
  needs: ['db'],
  run: async ({ input, deps }) => ({ name: deps.db.find(input.id), deps }),
});
const cache = tool({
  id: 'get-cache',
  name: 'get-cache',
  description: 'get-cache',
  input: z.string(),
  needs: ['redis'],
  run: async ({ input, deps }) => ({ value: deps.redis.get(input), deps }),
});

describe('start', () => {
  test('runs a tool by key with parsed input', async () => {
    const app = start({ tools: { user }, deps: { db }, log });

    await expect(app.run('user', { id: '7' })).resolves.toMatchObject({ name: 'user 7' });
  });

  test('passes only the declared deps', async () => {
    const app = start({ tools: { user, cache }, deps: { db, redis }, log });

    await expect(app.run('user', { id: '7' })).resolves.toStrictEqual({
      name: 'user 7',
      deps: { db },
    });
    await expect(app.run('cache', 'a')).resolves.toStrictEqual({
      value: 'value a',
      deps: { redis },
    });
  });

  test('rejects with the error a tool throws', async () => {
    const fail = tool({
      id: 'fail',
      name: 'fail',
      description: 'fail',
      input: z.string(),
      needs: [],
      run: async () => {
        throw new Error('boom');
      },
    });

    await expect(start({ tools: { fail }, log }).run('fail', 'a')).rejects.toThrow('boom');
  });

  test('rejects an unknown key', async () => {
    const app = start({ tools: { user }, deps: { db }, log });

    // @ts-expect-error nope is not registered
    await expect(app.run('nope', {})).rejects.toThrow('Unknown tool: nope');
  });

  test('refuses two different things with one id, however deep', () => {
    const { workflow } = createKit<Deps>();
    const inner = tool({
      id: 'same',
      name: 'same',
      description: 'same',
      input: z.string(),
      needs: [],
      run: async () => 'a',
    });
    const outer = tool({
      id: 'same',
      name: 'same',
      description: 'same',
      input: z.string(),
      needs: [],
      run: async () => 'b',
    });
    const flow = workflow({
      id: 'flow',
      name: 'flow',
      description: 'flow',
      input: z.string(),
    }).step(inner);

    expect(() => start({ workflows: { flow }, tools: { outer }, log })).toThrow(
      'Two different things have the id "same"',
    );
    expect(() => start({ workflows: { flow }, tools: { inner }, log })).not.toThrow();
  });

  test('people see the name and description', async () => {
    const wipe = tool({
      id: 'wipe',
      name: 'Delete everything',
      description: 'Cannot be undone',
      input: z.string(),
      needs: [],
      approve: true,
      run: async () => 'gone',
    });
    const { question } = await paused(start({ tools: { wipe }, log }).run('wipe', 'x'));

    expect(question).toStrictEqual({
      type: 'approval',
      tool: 'wipe',
      name: 'Delete everything',
      description: 'Cannot be undone',
      input: 'x',
    });
  });
});

import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit, mockModel } from '#src/index';
import { log } from '#test/log';

type Db = { find(id: string): Promise<{ name: string }> };
type Redis = { get(key: string): Promise<string | null> };
type Deps = { db: Db; redis: Redis };

const { tool, agent, workflow } = createKit<Deps>();
const input = z.object({ id: z.string(), limit: z.string().transform(Number) });

describe('tool types', () => {
  test("input is the schema's output type", () => {
    tool({
      id: 'get-user',
      name: 'get-user',
      description: 'get-user',
      input,
      needs: ['db'],
      run: async (ctx) => {
        expectTypeOf(ctx.input).toEqualTypeOf<{ id: string; limit: number }>();
      },
    });
  });

  test('deps holds only the keys in needs', () => {
    tool({
      id: 'get-user',
      name: 'get-user',
      description: 'get-user',
      input,
      needs: ['db'],
      run: async ({ deps }) => {
        expectTypeOf(deps).toEqualTypeOf<Pick<Deps, 'db'>>();

        // @ts-expect-error redis is not in needs
        return deps.redis;
      },
    });
  });

  test('deps holds every key in needs', () => {
    tool({
      id: 'get-user',
      name: 'get-user',
      description: 'get-user',
      input,
      needs: ['db', 'redis'],
      run: async ({ deps }) => {
        expectTypeOf(deps).toEqualTypeOf<Pick<Deps, 'db' | 'redis'>>();
      },
    });
  });

  test('empty needs gives empty deps', () => {
    tool({
      id: 'echo',
      name: 'echo',
      description: 'echo',
      input,
      needs: [],
      run: async ({ deps }) => {
        expectTypeOf<keyof typeof deps>().toEqualTypeOf<never>();

        // @ts-expect-error nothing is in needs
        return deps.db;
      },
    });
  });

  test('an unknown key in needs fails', () => {
    const bad = tool({
      id: 'get-user',
      name: 'get-user',
      description: 'get-user',
      input,
      // @ts-expect-error mail is not a key of Deps
      needs: ['mail'],
      run: async () => 'ok',
    });

    expectTypeOf(bad.id).toEqualTypeOf<string>();
  });

  test('input must be a Standard Schema', () => {
    const bad = tool({
      id: 'get-user',
      name: 'get-user',
      description: 'get-user',
      // @ts-expect-error a plain object is not a schema
      input: { id: 'string' },
      needs: [],
      run: async () => 'ok',
    });

    expectTypeOf(bad.id).toEqualTypeOf<string>();
  });

  test('run is typed on the tool itself', () => {
    const user = tool({
      id: 'get-user',
      name: 'get-user',
      description: 'get-user',
      input,
      needs: ['db'],
      run: async ({ input: { id }, deps }) => deps.db.find(id),
    });
    const db: Db = { find: async (id) => ({ name: id }) };

    expectTypeOf(user.run({ input: { id: '1', limit: 1 }, deps: { db } })).toEqualTypeOf<
      Promise<{ name: string }>
    >();

    // @ts-expect-error db is needed
    void user.run({ input: { id: '1', limit: 1 }, deps: {} });
    // @ts-expect-error id must be a string
    void user.run({ input: { id: 1, limit: 1 }, deps: { db } });
  });

  test('a name and a description are required', () => {
    const rest = { id: 'a', input, needs: [], run: async (): Promise<number> => 1 };

    // @ts-expect-error name is missing
    expectTypeOf(tool({ ...rest, description: '' })).toHaveProperty('run');
    // @ts-expect-error description is missing
    expectTypeOf(tool({ ...rest, name: '' })).toHaveProperty('run');
  });

  test('a tool, an agent and a workflow can run in the background', () => {
    const about = { id: 'a', name: 'a', description: 'a', background: true } as const;
    const work = tool({ ...about, input: z.string(), needs: [], run: async () => 1 });
    const chat = agent({ ...about, model: mockModel([]), instructions: '', tools: { work } });
    const flow = workflow({ ...about, input: z.string() }).step(work);

    expectTypeOf(work.background).toEqualTypeOf<boolean | undefined>();
    expectTypeOf(chat.background).toEqualTypeOf<boolean | undefined>();
    expectTypeOf(flow.background).toEqualTypeOf<boolean | undefined>();

    // @ts-expect-error it is either in the background or not
    tool({ ...about, background: 'later', input: z.string(), needs: [], run: async () => 1 });
  });

  test('a kit without a type has no dependencies to ask for', () => {
    const about = { id: 'clock', name: 'Clock', description: 'Tells the time' } as const;
    const kit = createKit();
    const clock = kit.tool({
      ...about,
      input: z.string(),
      needs: [],
      run: async ({ input: zone }) => zone.length,
    });
    const app = kit.start({ tools: { clock }, log });

    expectTypeOf(app.run('clock', 'UTC')).toEqualTypeOf<Promise<number>>();

    // @ts-expect-error there is no such dependency
    kit.tool({ ...about, input: z.string(), needs: ['db'], run: async () => 1 });
  });
});

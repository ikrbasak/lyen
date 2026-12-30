import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit, mockModel } from '#src/index';

type Deps = {
  db: { find(id: string): Promise<{ name: string }> };
  mail: { send(): Promise<number> };
};

declare const db: Deps['db'];
declare const mail: Deps['mail'];

const { tool, agent, workflow, start } = createKit<Deps>();
const input = z.object({ id: z.string() });
const user = tool({
  id: 'user',
  input,
  needs: ['db'],
  run: async (ctx) => ctx.deps.db.find(ctx.input.id),
});
const send = tool({
  id: 'send',
  input: z.object({ name: z.string() }),
  needs: ['mail'],
  run: async ({ deps }) => deps.mail.send(),
});
const next = tool({ id: 'next', input: z.number(), needs: [], run: async (ctx) => ctx.input + 1 });

describe('workflow types', () => {
  test('data and needs flow from stage to stage', () => {
    const flow = workflow({ id: 'flow', input })
      .step(user)
      .step(send)
      .map(({ data, input: first }) => {
        expectTypeOf(data).toEqualTypeOf<number>();
        expectTypeOf(first).toEqualTypeOf<{ id: string }>();

        return [data, 2];
      })
      .each(next, { limit: 2 });

    expectTypeOf(flow.needs).toEqualTypeOf<readonly ('db' | 'mail')[]>();

    const app = start({ tools: { flow }, deps: { db, mail } });

    expectTypeOf(app.run('flow', { id: '1' })).toEqualTypeOf<Promise<readonly number[]>>();

    // @ts-expect-error mail is missing
    start({ tools: { flow }, deps: { db } });
  });

  test('a tool that cannot take the data fails', () => {
    // @ts-expect-error send needs a name, and gets an id
    expectTypeOf(workflow({ id: 'flow', input }).step(send)).toHaveProperty('graph');
    // @ts-expect-error next needs a number
    expectTypeOf(workflow({ id: 'flow', input }).parallel({ next })).toHaveProperty('graph');
    // @ts-expect-error the data is not a list
    expectTypeOf(workflow({ id: 'flow', input }).each(user)).toHaveProperty('graph');
  });

  test('parallel returns results by key', () => {
    const flow = workflow({ id: 'flow', input }).parallel({ user, again: user });
    const app = start({ tools: { flow }, deps: { db } });

    expectTypeOf(app.run('flow', { id: '' })).toEqualTypeOf<
      Promise<{ readonly user: { name: string }; readonly again: { name: string } }>
    >();
  });

  test('branch takes only its own keys, and returns any of the results', () => {
    const count = tool({ id: 'count', input, needs: [], run: async () => 1 });
    const flow = workflow({ id: 'flow', input }).branch(() => 'count', { count, user });
    const app = start({ tools: { flow }, deps: { db } });

    expectTypeOf(app.run('flow', { id: '' })).toEqualTypeOf<Promise<number | { name: string }>>();
    // @ts-expect-error other is not one of the tools
    expectTypeOf(workflow({ id: 'x', input }).branch(() => 'other', { user })).toBeObject();
  });

  test('ask types the answer', () => {
    workflow({ id: 'flow', input })
      .ask(({ data }) => data.id, z.boolean())
      .map(({ data }) => {
        expectTypeOf(data).toEqualTypeOf<{
          readonly data: { id: string };
          readonly answer: boolean;
        }>();

        return data;
      });
  });

  test('an agent is a step, and a workflow is a tool of an agent', () => {
    const chat = agent({ id: 'chat', model: mockModel([]), instructions: '', tools: { user } });
    const flow = workflow({ id: 'flow', input: z.string() })
      .step(chat)
      .map(({ data }) => data.text);
    const boss = agent({ id: 'boss', model: mockModel([]), instructions: '', tools: { flow } });

    expectTypeOf(boss.needs).toEqualTypeOf<readonly 'db'[]>();
  });
});

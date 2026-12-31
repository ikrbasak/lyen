import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit } from '#src/index';
import { log } from '#test/log';

type Deps = { user: { name: string } };

const { tool, workflow, topic, start } = createKit<Deps>();
const paid = topic({
  id: 'paid',
  name: 'Paid',
  description: 'An order was paid',
  data: z.object({
    order: z.string(),
    at: z.iso.date().transform(Number),
    tags: z.string().array(),
  }),
});
type Paid = { order: string; at: number; tags: string[] };
const base = { id: 'a', name: 'A', description: 'Does a', input: z.string() };
const mail = tool({
  ...base,
  needs: ['user'],
  run: async ({ wait }) => {
    expectTypeOf(await wait(paid, { match: { order: 'a' } })).toEqualTypeOf<Paid | undefined>();
    // @ts-expect-error a list cannot be matched
    expectTypeOf(wait(paid, { match: { tags: [] } })).not.toBeAny();
  },
});
const app = start({ tools: { mail }, context: ['user'], log });
const about = { id: 'b', name: 'B', description: 'Does b' };
const user = { name: 'Ada' };

describe('topic types', () => {
  test('an event is typed from its topic', () => {
    expectTypeOf(app.send(paid, { order: 'a', at: '2026-01-01', tags: [] })).resolves.toBeString();
    // @ts-expect-error the order must be a text
    expectTypeOf(app.send(paid, { order: 1, at: '2026-01-01', tags: [] })).not.toBeAny();
  });

  test('a trigger gives the input and context of its tool', () => {
    app.on(paid, {
      ...about,
      run: 'mail',
      input: (data) => {
        expectTypeOf(data).toEqualTypeOf<Paid>();

        return data.order;
      },
      context: () => ({ user }),
    });

    // @ts-expect-error the user is missing
    app.on(paid, { ...about, run: 'mail', input: () => 'a' });

    const wrong = { ...about, context: () => ({ user }), input: () => 1 } as const;

    // @ts-expect-error the input must be a text
    app.on(paid, { ...wrong, run: 'mail' });
  });

  test('a workflow adds the event to its data', () => {
    const flow = workflow(base).wait(paid, { match: ({ data }) => ({ order: data }) });

    expectTypeOf<Awaited<ReturnType<typeof flow.run>>>().toEqualTypeOf<{
      readonly data: string;
      readonly event: Paid | undefined;
    }>();
  });
});

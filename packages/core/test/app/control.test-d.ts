import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit } from '#src/index';
import { log } from '#test/log';

type Deps = { session: string };

const { tool, start } = createKit<Deps>();
const mine = tool({
  id: 'mine',
  name: 'mine',
  description: 'mine',
  input: z.string(),
  needs: ['session'],
  run: async () => 1,
});

describe('run control types', () => {
  const app = start({ tools: { mine }, context: ['session'], log });

  test('continue is typed like run', () => {
    expectTypeOf(app.continue('mine', 'id', { context: { session: '' } })).toEqualTypeOf<
      Promise<number>
    >();

    // @ts-expect-error the context is missing
    void app.continue('mine', 'id');
    // @ts-expect-error there is no such tool
    void app.continue('other', 'id', { context: { session: '' } });
  });

  test('only a new run takes an id', () => {
    expectTypeOf(app.run('mine', '', { id: 'id', context: { session: '' } })).toEqualTypeOf<
      Promise<number>
    >();

    // @ts-expect-error a continued run keeps its id
    void app.resume('mine', 'id', true, { id: 'other', context: { session: '' } });
  });

  test('a nudge is a text or a message', () => {
    expectTypeOf(app.nudge('id', { role: 'user', content: 'Hi' })).toEqualTypeOf<Promise<void>>();

    // @ts-expect-error a number is neither
    void app.nudge('id', 1);
  });
});

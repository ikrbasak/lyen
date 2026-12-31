import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit, mockModel } from '#src/index';
import type { Judgment, Reached } from '#src/index';
import { log } from '#test/log';

type Deps = { clock: { now(): number }; db: { find(id: string): string } };

const { agent, start } = createKit<Deps>();
const model = mockModel([]);
const about = { id: 'chat', name: 'Chat', description: 'Answers', model, instructions: '' };

describe('goal types', () => {
  test('the result says whether the goal was reached', async () => {
    const chat = agent({ ...about, goal: { text: 'Answer', judge: model } });
    const res = await start({ agents: { chat }, log }).run('chat', 'Hi');

    expectTypeOf(res.goal).toEqualTypeOf<Reached | undefined>();

    // @ts-expect-error nothing is missing when the goal may have been reached
    expectTypeOf(res.goal?.missing).toBeString();

    expectTypeOf<Extract<Reached, { reached: false }>['missing']>().toBeString();
  });

  test('a function gets the typed output and only its own deps', () => {
    agent({
      ...about,
      output: z.object({ age: z.number() }),
      needs: ['clock'],
      goal: {
        text: ({ deps }) => `Before ${deps.clock.now()}`,
        judge: ({ data, deps }) => {
          expectTypeOf(data).toEqualTypeOf<{ age: number }>();
          expectTypeOf(deps).toEqualTypeOf<Pick<Deps, 'clock'>>();

          return { reached: true };
        },
      },
    });
  });

  test('without an output, the data is a text', () => {
    agent({
      ...about,
      goal: {
        text: 'Answer',
        judge: ({ data }) => {
          expectTypeOf(data).toBeString();

          return { reached: true };
        },
      },
    });
  });

  test('a judge must say what is missing', () => {
    // @ts-expect-error the agent would not know how to go on
    agent({ ...about, goal: { text: 'Answer', judge: () => ({ reached: false }) } });
    // @ts-expect-error a judge that forgets to answer must not count as content
    agent({ ...about, goal: { text: 'Answer', judge: ({ text }) => ({ missing: text }) } });
    // @ts-expect-error a goal needs a judge
    agent({ ...about, goal: { text: 'Answer' } });

    expectTypeOf<{ reached: false }>().not.toExtend<Judgment>();
    expectTypeOf<undefined>().not.toExtend<Judgment>();
  });
});

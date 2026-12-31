import { createKit, createStore, mockModel } from '@lyen/core';
import { pino } from 'pino';
import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import {
  actor,
  converse,
  createDataset,
  createMonitor,
  equal,
  evaluate,
  reached,
  relevant,
} from '#src/index';
import type { Average, Conversation, Scorer } from '#src/index';

const { agent, start } = createKit<object>();
const model = mockModel([]);
const store = createStore();
const log = pino({ enabled: false });
const about = { id: 'a', name: 'A', description: 'Tests' } as const;
const chat = agent({ ...about, model, instructions: '' });
const app = start({ agents: { chat }, log });
const short: Scorer<{ data: { text: string } }, 'short'> = {
  ...about,
  id: 'short',
  score: () => 1,
};

describe('live and saved types', () => {
  test('a monitor fits the runs that its scorers can read', async () => {
    const quality = createMonitor({ ...about, scorers: [relevant(model), short], store, log });

    expectTypeOf(app.watch('chat', quality.add)).toEqualTypeOf<() => void>();
    expectTypeOf(await quality.average()).toEqualTypeOf<
      Readonly<Partial<Record<'relevant' | 'short', Average>>>
    >();
  });

  test('a monitor whose scorers need an expected answer does not fit', () => {
    const wrong = createMonitor({ ...about, scorers: [relevant(model), equal()], store, log });

    // @ts-expect-error a live run has no expected answer
    expectTypeOf(app.watch('chat', wrong.add)).not.toBeAny();
  });

  test('the cases of a dataset have the type of its schema', async () => {
    const schema = z.object({ input: z.string(), size: z.string().transform(Number) });
    const data = createDataset({ ...about, schema, store });

    expectTypeOf(data.add).parameter(0).toEqualTypeOf<readonly { input: string; size: string }[]>();
    expectTypeOf(await data.cases()).toEqualTypeOf<
      readonly ({ input: string; size: number } & { readonly id: string })[]
    >();
    // @ts-expect-error a case needs a size
    expectTypeOf(data.add([{ input: 'a' }])).not.toBeAny();
    // @ts-expect-error cases need an input
    expectTypeOf(createDataset({ ...about, schema: z.object({}), store })).not.toBeAny();
  });

  test('a conversation is scored as a whole', async () => {
    const report = await evaluate({
      ...about,
      cases: [{ input: 'Hi', goal: 'A refund' }],
      run: async ({ input, goal, signal }) =>
        converse({
          first: input,
          user: actor({ model, goal }),
          say: async (prompt, { thread }) => app.run('chat', { prompt, thread }, { signal }),
        }),
      scorers: [reached(model)],
    });

    expectTypeOf(report.rows[0]?.data).toEqualTypeOf<Conversation | undefined>();
  });

  test('a case without a goal does not fit', () => {
    const base = { ...about, cases: [{ input: 'Hi' }], run: async (): Promise<string> => '' };

    // @ts-expect-error the cases have no goal
    expectTypeOf(evaluate({ ...base, scorers: [reached(model)] })).not.toBeAny();
  });
});

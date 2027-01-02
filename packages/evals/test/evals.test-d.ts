import { mockModel } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import {
  calls,
  correct,
  enough,
  equal,
  evaluate,
  faithful,
  found,
  includes,
  ranked,
  worked,
} from '#src/index';
import type { Report } from '#src/index';

const model = mockModel([]);
const base = {
  id: 'a',
  name: 'A',
  description: 'Tests',
  cases: [{ input: 1, expected: 'a' }],
  run: async (): Promise<string> => 'a',
};

const sourced = async (): Promise<{ text: string; sources: readonly string[] }> => ({
  text: 'a',
  sources: [],
});
const wrong = async (): Promise<{ sources: number }> => ({ sources: 1 });
const silent = async (): Promise<{ messages: [] }> => ({ messages: [] });
const hits = async (): Promise<{ doc: string }[]> => [];

describe('evaluate types', () => {
  test('scorers see the case and the result, and name the scores', async () => {
    const report = await evaluate({
      id: 'a',
      name: 'A',
      description: 'Tests',
      cases: [{ input: 1, extra: true }],
      run: async ({ input }) => String(input),
      scorers: [
        {
          id: 'mine',
          name: 'Mine',
          description: 'Is mine',
          score: ({ input, extra, data }): boolean => {
            expectTypeOf(input).toExtend<number>();
            expectTypeOf(extra).toExtend<boolean>();
            expectTypeOf(data).toEqualTypeOf<string>();

            return true;
          },
        },
      ],
      min: { mine: 1 },
    });

    expectTypeOf(report.scores).toEqualTypeOf<Readonly<Record<'mine', number>>>();
    expectTypeOf(report).toExtend<Report>();
  });

  test('a scorer that needs more than the cases have does not compile', () => {
    expectTypeOf(evaluate({ ...base, scorers: [equal()] })).not.toBeAny();
    // @ts-expect-error the cases have no sources
    expectTypeOf(evaluate({ ...base, scorers: [faithful(model)] })).not.toBeAny();
    // @ts-expect-error the cases have no sources for a search
    expectTypeOf(evaluate({ ...base, scorers: [enough(model)] })).not.toBeAny();
    expectTypeOf(evaluate({ ...base, scorers: [correct(model)] })).not.toBeAny();
    // @ts-expect-error the result is not the answer of an agent
    expectTypeOf(evaluate({ ...base, scorers: [calls({ tools: [] })] })).not.toBeAny();
    // @ts-expect-error there is no such scorer
    expectTypeOf(evaluate({ ...base, scorers: [equal()], min: { other: 1 } })).not.toBeAny();
  });

  test('sources come from the case or from the run', () => {
    expectTypeOf(
      evaluate({ ...base, run: sourced, scorers: [faithful(model), enough(model)] }),
    ).not.toBeAny();
    // @ts-expect-error the sources are not texts
    expectTypeOf(evaluate({ ...base, run: wrong, scorers: [faithful(model)] })).not.toBeAny();
  });

  test('tools and documents that a scorer compares with are in the case', () => {
    const tools = [{ input: 1, tools: ['find'] }];
    const docs = [{ input: 1, docs: ['a'] }];

    expectTypeOf(
      evaluate({ ...base, cases: tools, run: silent, scorers: [calls(), worked()] }),
    ).not.toBeAny();
    // @ts-expect-error the cases name no tools
    expectTypeOf(evaluate({ ...base, run: silent, scorers: [calls()] })).not.toBeAny();
    expectTypeOf(
      evaluate({ ...base, cases: docs, run: hits, scorers: [found(), ranked()] }),
    ).not.toBeAny();
    // @ts-expect-error the cases name no documents
    expectTypeOf(evaluate({ ...base, run: hits, scorers: [found()] })).not.toBeAny();
    // @ts-expect-error the result is not a list of hits
    expectTypeOf(evaluate({ ...base, cases: docs, scorers: [ranked()] })).not.toBeAny();
  });

  test('an inline run is typed next to scorers that are ready', async () => {
    const reply = { text: 'a', messages: [{ role: 'assistant', content: 'a' }] };
    const report = await evaluate({
      id: 'a',
      name: 'A',
      description: 'Tests',
      cases: [{ input: 'a', expected: 'a' }],
      run: async ({ input }) => ({ ...reply, input }),
      scorers: [includes(), calls({ tools: [] })],
    });

    expectTypeOf(report.scores).toEqualTypeOf<Readonly<Record<'includes' | 'calls', number>>>();
  });

  test('cases can differ', async () => {
    const report = await evaluate({
      id: 'a',
      name: 'A',
      description: 'Tests',
      cases: [
        { input: 'a', expected: 'b' },
        { input: 'c', expected: 'd' },
      ],
      run: async ({ input }) => ({ text: input, messages: [] }),
      scorers: [includes(), calls({ tools: [] })],
      min: { includes: 1 },
    });

    expectTypeOf(report.scores).toEqualTypeOf<Readonly<Record<'includes' | 'calls', number>>>();
  });

  test('every case needs what a scorer reads', () => {
    const report = evaluate({
      id: 'a',
      name: 'A',
      description: 'Tests',
      cases: [{ input: 'a', expected: 'b' }, { input: 'c' }],
      run: async ({ input }) => input,
      // @ts-expect-error the second case has nothing that is expected
      scorers: [includes()],
    });

    expectTypeOf(report).not.toBeAny();
  });
});

import type { Archive } from '@lyen/core';
import type { Case } from '#src/case';
import { fill, minute, run } from '#src/past';

// How an archive adds up its runs.
export const totals: readonly Case<Archive>[] = [
  {
    name: 'totals without groups is one row',
    run: async (own) => {
      await fill(own);
      return own.totals({ first: 5 });
    },
    expected: [
      {
        count: 4,
        failed: 1,
        took: { mean: 30, high: 50 },
        usage: { input: 14, output: 11, cost: 0.75 },
      },
    ],
  },
  {
    name: 'totals by user, the most first, and those without one',
    run: async (own) => {
      await fill(own);
      const rows = await own.totals({ by: 'user', first: 5 });
      return rows.map(({ key, count, took }) => [key, count, took]);
    },
    expected: [
      ['ada', 2, { mean: 30, high: 50 }],
      [undefined, 1, undefined],
      ['bob', 1, undefined],
    ],
  },
  {
    name: 'totals by model counts the calls of the runs that fit',
    run: async (own) => {
      await fill(own);
      const all = await own.totals({ by: 'model', first: 5 });
      const some = await own.totals({ by: 'model', user: 'bob', first: 5 });
      return [all, some, await own.totals({ by: 'tool', first: 5 })];
    },
    expected: [
      [
        {
          key: 'gpt',
          count: 3,
          failed: 1,
          took: { mean: 25.5, high: 50 },
          usage: { input: 11, output: 7, cost: 0.5 },
        },
        {
          key: 'claude',
          count: 1,
          failed: 0,
          took: { mean: 50, high: 50 },
          usage: { input: 3, output: 4, cost: 0.25 },
        },
      ],
      [{ key: 'gpt', count: 1, failed: 1, usage: { input: 0, output: 0 } }],
      [],
    ],
  },
  {
    name: 'totals for each minute, and only the first rows',
    run: async (own) => {
      await fill(own);
      const rows = await own.totals({ by: 'name', every: minute, first: 5 });
      const few = await own.totals({ every: minute, first: 1 });
      return [rows.map(({ key, from, count }) => [key, from, count]), few.map(({ from }) => from)];
    },
    expected: [
      [
        ['chat', 0, 2],
        ['report', 0, 1],
        ['chat', minute, 1],
      ],
      [0],
    ],
  },
  {
    name: 'the high time is the one that 95 of 100 do not exceed',
    run: async (own) => {
      const list = [...Array.from({ length: 100 }).keys()];
      await own.save({
        runs: list.map((at) => run(String(at), 1, { time: 2 + at })),
        steps: [],
      });
      const [row] = await own.totals({ first: 1 });
      return row?.took;
    },
    expected: { mean: 50.5, high: 95 },
  },
];

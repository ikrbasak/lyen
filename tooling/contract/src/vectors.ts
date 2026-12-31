import type { Vectors } from '@lyen/core';
import type { Case } from '#src/case';

async function fill(own: Vectors): Promise<void> {
  await own.set([
    { id: 'east', vector: [2, 0], data: { user: 'ada', page: 1, open: true } },
    { id: 'north', vector: [0, 3], data: { user: 'ada', page: 2, open: true } },
    { id: 'west', vector: [-1, 0], data: { user: 'bob', page: 1, open: false } },
  ]);
}

type Query = Parameters<Vectors['find']>[0];

async function ids(own: Vectors, query: Partial<Query> = {}): Promise<readonly string[]> {
  const found = await own.find({ vector: [1, 0.5], top: 10, ...query });
  return found.map(({ id }) => id);
}

/** What every set of vectors must do. */
export const vectors: readonly Case<Vectors>[] = [
  { name: 'find in an empty set', run: ids, expected: [] },
  {
    name: 'find returns the closest first, with data and a score',
    run: async (own) => {
      await fill(own);
      const [first] = await own.find({ vector: [5, 0], top: 1 });
      return { ...first, score: first?.score.toFixed(3) };
    },
    expected: { id: 'east', data: { user: 'ada', page: 1, open: true }, score: '1.000' },
  },
  {
    name: 'find sorts and cuts',
    run: async (own) => {
      await fill(own);
      return [await ids(own), await ids(own, { top: 2 })];
    },
    expected: [
      ['east', 'north', 'west'],
      ['east', 'north'],
    ],
  },
  {
    name: 'find filters by every value and its type',
    run: async (own) => {
      await fill(own);
      return Promise.all(
        [{ user: 'ada', page: 1 }, { open: false }, { page: '1' }, { open: 1 }, { other: 1 }].map(
          async (where) => ids(own, { where }),
        ),
      );
    },
    expected: [['east'], ['west'], [], [], []],
  },
  {
    name: 'any text can be the name of a value',
    run: async (own) => {
      const names = [
        '$',
        '$.a',
        '[0]',
        '0',
        'a.b',
        'a b',
        'ä',
        '_a',
        '"q"',
        String.raw`back\slash`,
      ];
      await own.set(names.map((id) => ({ id, vector: [1, 0], data: { [id]: true } })));
      const found = await Promise.all(names.map(async (id) => ids(own, { where: { [id]: true } })));
      return found.flat().length === names.length && found.every(([id], at) => id === names[at]);
    },
    expected: true,
  },
  {
    name: 'the last of two items with one id wins',
    run: async (own) => {
      await own.set([
        { id: 'a', vector: [1, 0], data: { turn: 1 } },
        { id: 'a', vector: [1, 0], data: { turn: 2 } },
      ]);
      const found = await own.find({ vector: [1, 0], top: 5 });
      return found.map(({ data }) => data);
    },
    expected: [{ turn: 2 }],
  },
  {
    name: 'nothing can be added',
    run: async (own) => {
      await own.set([]);
      return ids(own);
    },
    expected: [],
  },
  {
    name: 'set replaces, and delete removes what fits',
    run: async (own) => {
      await fill(own);
      await own.set([{ id: 'west', vector: [1, 0.5], data: { user: 'bob' } }]);
      const before = await ids(own);
      await own.delete({ user: 'ada' });
      return [before, await ids(own)];
    },
    expected: [['west', 'east', 'north'], ['west']],
  },
];

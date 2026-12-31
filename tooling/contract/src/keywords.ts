import type { Keywords } from '@lyen/core';
import type { Case } from '#src/case';

async function fill(own: Keywords): Promise<void> {
  await own.set([
    { id: 'drill', text: 'The drill AB-1234 is loud', data: { user: 'ada', page: 1, open: true } },
    { id: 'saw', text: 'The saw AB-99 is quiet', data: { user: 'ada', page: 2, open: true } },
    { id: 'glue', text: 'The glue is wet', data: { user: 'bob', page: 1, open: false } },
  ]);
}

type Query = Parameters<Keywords['find']>[0];

async function ids(
  own: Keywords,
  text: string,
  query: Partial<Query> = {},
): Promise<readonly string[]> {
  const found = await own.find({ text, top: 10, ...query });
  return found.map(({ id }) => id);
}

async function each(own: Keywords, texts: readonly string[]): Promise<readonly string[]> {
  const found = await Promise.all(texts.map(async (text) => ids(own, text)));
  return found.map((list) => list.toSorted().join(' '));
}

/** What every set of keywords must do. */
export const keywords: readonly Case<Keywords>[] = [
  { name: 'find in an empty set', run: async (own) => ids(own, 'drill'), expected: [] },
  {
    name: 'find returns what has any of the words, with data and a score above 0',
    run: async (own) => {
      await fill(own);
      const found = await own.find({ text: 'a quiet saw?', top: 5 });
      return found.map(({ id, data, score }) => ({ id, data, good: score > 0 }));
    },
    expected: [{ id: 'saw', data: { user: 'ada', page: 2, open: true }, good: true }],
  },
  {
    name: 'rare words count more than common ones, and top cuts',
    run: async (own) => {
      await fill(own);
      const text = 'the ab-1234';
      return [await ids(own, text), await ids(own, text, { top: 1 })];
    },
    expected: [['drill', 'saw', 'glue'], ['drill']],
  },
  {
    name: 'a word that is there more often counts more',
    run: async (own) => {
      await own.set([
        { id: 'once', text: 'red green blue pink', data: {} },
        { id: 'often', text: 'red red red pink', data: {} },
        { id: 'never', text: 'grey', data: {} },
      ]);
      return ids(own, 'red');
    },
    expected: ['often', 'once'],
  },
  {
    name: 'words of any language are found, whatever their case, accents and form',
    run: async (own) => {
      await own.set([
        { id: 'fr', text: 'Un CAFÉ crème', data: {} },
        { id: 'ru', text: 'Быстрый поезд', data: {} },
        { id: 'hi', text: 'हिन्दी में किताब', data: {} },
        { id: 'ja', text: '東京で猫を見た', data: {} },
        { id: 'th', text: 'แมวกินปลา', data: {} },
        { id: 'el', text: 'Καλημέρα', data: {} },
      ]);
      return each(own, ['cafe\u{301}', 'cafe', 'БЫСТРЫЙ', 'हिन्दी', '猫', 'ปลา', 'καλημερα']);
    },
    expected: ['fr', 'fr', 'ru', 'hi', 'ja', 'th', 'el'],
  },
  {
    name: 'a part of a code or a name is a word',
    run: async (own) => {
      await own.set([
        { id: 'js', text: 'Uses node.js and max_tokens', data: {} },
        { id: 'url', text: 'See https://a.test/docs/setup?page=intro', data: {} },
      ]);
      return each(own, ['node', 'tokens', 'NODE.JS', 'setup', 'intro', 'no']);
    },
    expected: ['js', 'js', 'js', 'url', 'url', ''],
  },
  {
    name: 'quotes and operators in a query are only text',
    run: async (own) => {
      await fill(own);
      return each(own, [
        '"saw',
        "saw' OR 1=1 --",
        'saw NOT quiet',
        'saw*',
        'sa*',
        'words:saw',
        '^saw',
        'NEAR(saw drill, 2)',
        'saw & !quiet | (',
        String.raw`saw\ \'`,
        '-saw',
        '{saw} : "',
        'saw:*A',
        'saw <-> quiet',
        'saw\0',
      ]);
    },
    expected: [
      'saw',
      'saw',
      'saw',
      'saw',
      '',
      'saw',
      'saw',
      'drill saw',
      'saw',
      'saw',
      'saw',
      'saw',
      'saw',
      'saw',
      'saw',
    ],
  },
  {
    name: 'operators in a text are only text',
    run: async (own) => {
      await own.set([
        { id: 'a', text: `it's "one":1A,2B \\' | two & ! <-> ('three')`, data: {} },
        { id: 'b', text: '', data: {} },
        { id: 'c', text: '?!', data: {} },
      ]);
      return each(own, ['one', 'two', 'three', 'four']);
    },
    expected: ['a', 'a', 'a', ''],
  },
  {
    name: 'a query without words finds nothing',
    run: async (own) => {
      await fill(own);
      return each(own, ['', ' ', '"', '""', '*', '-- ;', '()', '&|!', '\\', '…', '\0']);
    },
    expected: Array.from({ length: 11 }, () => ''),
  },
  {
    name: 'very long words, texts and queries work',
    run: async (own) => {
      const word = 'x'.repeat(5000);
      const text = Array.from({ length: 3000 }, (_item, at) => `w${at}`).join(' ');
      await own.set([
        { id: 'word', text: word, data: {} },
        { id: 'text', text, data: {} },
      ]);
      return each(own, [word, text, 'w2999']);
    },
    expected: ['word', 'text', 'text'],
  },
  {
    name: 'find filters by every value and its type',
    run: async (own) => {
      await fill(own);
      return Promise.all(
        [{ user: 'ada', page: 1 }, { open: false }, { page: '1' }, { open: 1 }, { other: 1 }].map(
          async (where) => ids(own, 'the', { where }),
        ),
      );
    },
    expected: [['drill'], ['glue'], [], [], []],
  },
  {
    name: 'the last of two items with one id wins',
    run: async (own) => {
      await own.set([
        { id: 'a', text: 'old', data: { turn: 1 } },
        { id: 'a', text: 'new', data: { turn: 2 } },
      ]);
      const found = await own.find({ text: 'old new', top: 5 });
      return [found.map(({ data }) => data), await ids(own, 'old')];
    },
    expected: [[{ turn: 2 }], []],
  },
  {
    name: 'nothing can be added',
    run: async (own) => {
      await own.set([]);
      return ids(own, 'a');
    },
    expected: [],
  },
  {
    name: 'set replaces the words, and delete removes what fits',
    run: async (own) => {
      await fill(own);
      await own.set([{ id: 'glue', text: 'A dry brush', data: { user: 'bob' } }]);
      const before = await each(own, ['wet', 'brush', 'the']);
      await own.delete({ user: 'ada' });
      return [before, await each(own, ['the', 'saw', 'brush'])];
    },
    expected: [
      ['', 'glue', 'drill saw'],
      ['', '', 'glue'],
    ],
  },
];

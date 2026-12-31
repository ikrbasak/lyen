import type { ListOptions, Store } from '@lyen/core';
import type { Case } from '#src/case';

const value = { text: 'ä "quoted"', list: [1, null, { deep: true }], none: null };

async function fill(store: Store): Promise<void> {
  for (const key of ['b/3', 'a/1', 'b/1', 'b0', 'b/2', 'b/1/x', 'b']) {
    await store.set(key, key);
  }
}

function listed(opts: ListOptions | undefined, expected: readonly string[]): Case<Store> {
  return {
    name: `list with ${JSON.stringify(opts ?? {})}`,
    run: async (store) => {
      await fill(store);
      const list = await store.list('b/', opts);
      return list.map((entry) => entry.key);
    },
    expected,
  };
}

/** What every store must do. */
export const store: readonly Case<Store>[] = [
  { name: 'get of a missing key', run: async (own) => own.get('a'), expected: undefined },
  {
    name: 'set and get plain data',
    run: async (own) => {
      await own.set('a', value);
      return own.get('a');
    },
    expected: value,
  },
  {
    name: 'set replaces, and delete removes',
    run: async (own) => {
      await own.set('a', 1);
      await own.set('a', 2);
      const kept = await own.get('a');
      await own.delete('a');
      await own.delete('a');
      return [kept, await own.get('a')];
    },
    expected: [2, undefined],
  },
  {
    name: 'add writes only once',
    run: async (own) => {
      const added = await Promise.all([1, 2, 3].map(async (item) => own.add('a', item)));
      const kept = await own.get('a');
      await own.delete('a');
      return [added.filter(Boolean).length, typeof kept, await own.add('a', 0)];
    },
    expected: [1, 'number', true],
  },
  {
    name: 'undefined is a value for add',
    run: async (own) => [await own.add('a', undefined), await own.add('a', 1), await own.get('a')],
    expected: [true, false, undefined],
  },
  {
    name: 'clear removes only what starts with the prefix',
    run: async (own) => {
      await fill(own);
      await own.set('b%', 'b%');
      await own.clear('b/');
      await own.clear('b/');
      const list = await own.list('');
      return [list.map(({ key }) => key), await own.get('b/1')];
    },
    expected: [['a/1', 'b', 'b%', 'b0'], undefined],
  },
  {
    name: 'clear treats wildcards as text',
    run: async (own) => {
      await own.set('a%/1', 1);
      await own.set('ab/1', 1);
      await own.clear('a%/');
      const list = await own.list('');
      return list.map(({ key }) => key);
    },
    expected: ['ab/1'],
  },
  {
    name: 'clear removes many values',
    run: async (own) => {
      const all = Array.from({ length: 2500 }).keys();
      await Promise.all([...all].map(async (at) => own.set(`b/${at}`, at)));
      await own.clear('b/');
      return own.list('');
    },
    expected: [],
  },
  {
    name: 'list returns values',
    run: async (own) => {
      await own.set('a/1', value);
      return own.list('a/');
    },
    expected: [{ key: 'a/1', value }],
  },
  {
    name: 'list treats wildcards as text',
    run: async (own) => {
      await own.set('a%/1', 1);
      await own.set('ab/1', 1);
      const list = await own.list('a%/');
      return list.map(({ key }) => key);
    },
    expected: ['a%/1'],
  },
  listed(undefined, ['b/1', 'b/1/x', 'b/2', 'b/3']),
  listed({ first: 2 }, ['b/1', 'b/1/x']),
  listed({ last: 2 }, ['b/2', 'b/3']),
  listed({ last: 9 }, ['b/1', 'b/1/x', 'b/2', 'b/3']),
  listed({ after: 'b/1' }, ['b/1/x', 'b/2', 'b/3']),
  listed({ after: 'b/1', first: 1 }, ['b/1/x']),
  listed({ after: 'a' }, ['b/1', 'b/1/x', 'b/2', 'b/3']),
  listed({ after: 'b/3' }, []),
];

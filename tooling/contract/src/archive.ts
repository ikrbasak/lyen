import type { Archive } from '@lyen/core';
import type { Case } from '#src/case';
import { fill, run, step } from '#src/past';
import { totals } from '#src/totals';

const text = String.raw`null \u0000, "quotes" and 🦊`;

type Page = Parameters<Archive['list']>[0];

async function ids(own: Archive, page: Partial<Page> = {}): Promise<string> {
  const found = await own.list({ first: 10, ...page });
  return found.map(({ id }) => id).join('');
}

/** What every archive of runs must do. */
export const archive: readonly Case<Archive>[] = [
  ...totals,
  {
    name: 'an empty one has nothing',
    run: async (own) => [
      await ids(own),
      await own.count({}),
      await own.totals({ first: 5 }),
      await own.get('a'),
      await own.prune({ before: Infinity, first: 5 }),
    ],
    expected: ['', {}, [], undefined, 0],
  },
  {
    name: 'an empty batch is fine',
    run: async (own) => {
      await own.save({ runs: [], steps: [] });
      return ids(own);
    },
    expected: '',
  },
  {
    name: 'list has all of a run but its content, and what it used',
    run: async (own) => {
      await own.save({
        runs: [
          run('a', 1, { user: 'ada', thread: 't', tags: { plan: 'pro' }, error: 'No', input: 1 }),
        ],
        steps: [
          step('a', 's1', { usage: { input: 10, output: 5, cost: 0.5 } }),
          step('a', 's2', { usage: { input: 1, output: 2 } }),
        ],
      });
      return own.list({ first: 5 });
    },
    expected: [
      {
        id: 'a',
        name: 'chat',
        kind: 'agent',
        status: 'done',
        began: 1,
        time: 11,
        user: 'ada',
        thread: 't',
        tags: { plan: 'pro' },
        error: 'No',
        usage: { input: 11, output: 7, cost: 0.5 },
      },
    ],
  },
  {
    name: 'get has the content, and the steps in order',
    run: async (own) => {
      await own.save({
        runs: [run('a', 1, { input: { text }, question: false, data: [0, ''] })],
        steps: [
          step('a', 's3', { began: 9, parent: 's1', input: text, data: { deep: [1] } }),
          step('a', 's2', { status: 'failed', error: text }),
          step('a', 's1', { usage: { input: 0, output: 0, cost: 0 } }),
        ],
      });
      return own.get('a');
    },
    expected: {
      run: run('a', 1, {
        input: { text },
        question: false,
        data: [0, ''],
      }),
      steps: [
        step('a', 's3', {
          began: 9,
          parent: 's1',
          input: text,
          data: { deep: [1] },
        }),
        step('a', 's1', { usage: { input: 0, output: 0, cost: 0 } }),
        step('a', 's2', { status: 'failed', error: text }),
      ],
    },
  },
  {
    name: 'a later record replaces a run, which keeps its beginning and tags',
    run: async (own) => {
      await own.save({
        runs: [run('a', 5, { status: 'paused', tags: { plan: 'pro' }, question: 'Sure?' })],
        steps: [step('a', 's1')],
      });
      await own.save({ runs: [run('a', 20, { data: 1 })], steps: [step('a', 's2')] });
      const found = await own.get('a');
      return [found?.run, found?.steps.length];
    },
    expected: [run('a', 5, { time: 30, tags: { plan: 'pro' }, data: 1 }), 2],
  },
  {
    name: 'an older record changes nothing, and one of the same time does',
    run: async (own) => {
      await own.save({ runs: [run('a', 20)], steps: [] });
      await own.save({ runs: [run('a', 5, { status: 'queued' })], steps: [] });
      const old = await own.list({ first: 1 });
      await own.save({ runs: [run('a', 20, { status: 'failed' })], steps: [] });
      const same = await own.list({ first: 1 });
      return [...old, ...same].map(({ status }) => status);
    },
    expected: ['done', 'failed'],
  },
  {
    name: 'a step that is saved twice is there once',
    run: async (own) => {
      await own.save({ runs: [run('a', 1)], steps: [step('a', 's1')] });
      await own.save({ runs: [], steps: [step('a', 's1')] });
      const found = await own.get('a');
      return found?.steps.length;
    },
    expected: 1,
  },
  {
    name: 'list gives pages, the newest first',
    run: async (own) => {
      await fill(own);
      const first = await own.list({ first: 2 });
      return [
        await ids(own),
        first.map(({ id }) => id).join(''),
        await ids(own, { first: 2, after: first.at(-1) }),
        await ids(own, { after: { id: 'a', began: 100 } }),
        await ids(own, { first: 0 }),
      ];
    },
    expected: ['dcba', 'dc', 'ba', '', ''],
  },
  {
    name: 'list filters by everything at once',
    run: async (own) => {
      await fill(own);
      return Promise.all(
        [
          { name: 'chat' },
          { status: 'failed' as const },
          { status: ['failed', 'paused'] as const },
          { status: [] },
          { user: 'ada' },
          { user: 'ada', thread: 't1' },
          { thread: "' OR 1=1 --" },
          { tags: { plan: 'pro' } },
          { tags: { plan: 'pro', "it's": '"%_' } },
          { tags: { plan: 'pro', other: 'x' } },
          { tags: {} },
          { since: 200 },
          { until: 200 },
          { since: 200, until: 201, user: 'bob' },
          { since: 199.5, until: 200.5 },
          { since: -Infinity, until: Infinity },
        ].map(async (where) => ids(own, where)),
      );
    },
    expected: [
      'dba',
      'b',
      'cb',
      '',
      'da',
      'a',
      '',
      'a',
      'a',
      '',
      'dcba',
      'dcb',
      'a',
      'b',
      'cb',
      'dcba',
    ],
  },
  {
    name: 'count counts each status',
    run: async (own) => {
      await fill(own);
      return [await own.count({}), await own.count({ user: 'ada' })];
    },
    expected: [{ done: 2, failed: 1, paused: 1 }, { done: 2 }],
  },
  {
    name: 'delete removes the runs of an owner with their steps',
    run: async (own) => {
      await fill(own);
      await own.delete({ thread: 't2' });
      const first = await ids(own);
      await own.delete({ user: 'ada' });
      const second = await ids(own);
      await own.delete({ id: 'b' });
      const models = await own.totals({ by: 'model', first: 5 });
      return [first, second, await ids(own), models, await own.get('b')];
    },
    expected: ['cba', 'cb', 'c', [], undefined],
  },
  {
    name: 'prune removes some of those that have not changed since',
    run: async (own) => {
      await fill(own);
      const counts = [
        await own.prune({ before: 110, first: 5 }),
        await own.prune({ before: 211, first: 1 }),
        await own.prune({ before: 211, first: 5 }),
      ];
      return [counts, await ids(own), await own.totals({ by: 'agent', first: 5 })];
    },
    expected: [[0, 1, 2], 'd', []],
  },
  {
    name: 'check answers',
    run: async (own) => own.check?.(),
    expected: undefined,
  },
];

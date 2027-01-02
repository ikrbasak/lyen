import { mockModel } from '@lyen/core';
import type { Embedder } from '@lyen/core';
import { describe, expect, test } from 'vitest';
import {
  calls,
  close,
  compare,
  correct,
  enough,
  equal,
  evaluate,
  faithful,
  harmless,
  includes,
  judge,
  matches,
  relevant,
  similar,
  table,
} from '#src/index';
import type { Scorer } from '#src/index';

const cases = [
  { input: 'France', expected: 'Paris' },
  { input: 'Italy', expected: 'Rome' },
];

async function right({ input }: { input: string }): Promise<string> {
  return input === 'France' ? 'Paris' : 'Milan';
}

async function shaky({ input }: { input: string }): Promise<string> {
  if (input === 'Italy') {
    throw new Error('offline');
  }
  return 'Paris';
}

const short: Scorer<{ data: string }, 'short'> = {
  id: 'short',
  name: 'Short',
  description: 'Is short',
  score: ({ data }) => data.length < 9,
};
const odd: Scorer<unknown, 'odd'> = {
  id: 'odd',
  name: 'Odd',
  description: 'Is wrong',
  score: () => 7,
};

const grade = JSON.stringify({ reason: 'Fine', score: 7 });

describe('evals', () => {
  test('scores each case and averages them', async () => {
    const report = await evaluate({
      id: 'capitals',
      name: 'Capitals',
      description: 'Tests',
      cases,
      run: right,
      scorers: [equal(), short],
      min: { equal: 0.6 },
    });

    expect(report.scores).toStrictEqual({ equal: 0.5, short: 1 });
    expect(report).toHaveProperty('passed', false);
    expect(report.problems).toStrictEqual(['"equal" is 0.50, below 0.6']);
    expect(report.rows.map(({ data, scores }) => [data, scores.equal.score])).toStrictEqual([
      ['Paris', 1],
      ['Milan', 0],
    ]);
  });

  test('a failed run or scorer counts as 0 and does not lose the rest', async () => {
    const report = await evaluate({
      id: 'capitals',
      name: 'Capitals',
      description: 'Tests',
      cases,
      run: shaky,
      scorers: [equal(), odd],
    });

    expect(report.scores).toStrictEqual({ equal: 0.5, odd: 0 });
    expect(report.rows[1]?.error).toBe('offline');
    expect(report.problems.toSorted()).toStrictEqual([
      'Case 1 failed: offline',
      'Scorer "odd" failed on case 0: A score must be from 0 to 1, not 7',
    ]);
  });

  test('cases can repeat, and only so many run at once', async () => {
    const now = { active: 0, most: 0, count: 0 };
    const report = await evaluate({
      id: 'load',
      name: 'Load',
      description: 'Tests',
      cases,
      repeat: 3,
      limit: 2,
      run: async () => {
        now.active += 1;
        now.count += 1;
        now.most = Math.max(now.most, now.active);
        await Promise.resolve();
        now.active -= 1;
        return now.count;
      },
      scorers: [],
    });

    expect(now).toStrictEqual({ active: 0, most: 2, count: 6 });
    expect(report.rows.map(({ at }) => at)).toStrictEqual([0, 1, 0, 1, 0, 1]);
  });

  test('stops when the signal aborts', async () => {
    const signal = AbortSignal.abort(new Error('enough'));

    await expect(
      evaluate({
        id: 'a',
        name: 'A',
        description: 'Tests',
        cases,
        run: right,
        scorers: [],
        signal,
      }),
    ).rejects.toThrow('enough');
  });

  test('the texts of answers are compared in several ways', async () => {
    const embedder: Embedder = {
      id: 'fake',
      embed: async () => [
        [1, 0],
        [1, 1],
      ],
    };
    const { rows } = await evaluate({
      id: 'texts',
      name: 'Texts',
      description: 'Tests',
      cases: [{ input: 'a', expected: 'Kitten' }],
      run: async () => ({ text: 'sitten' }),
      scorers: [includes(), similar(), close(embedder)],
    });

    expect(rows[0]?.scores.includes).toStrictEqual({ score: 0, reason: 'Missing: Kitten' });
    expect(rows[0]?.scores.similar.score).toBeCloseTo(5 / 6);
    expect(rows[0]?.scores.close.score).toBeCloseTo(Math.SQRT1_2);
  });

  test('the tool calls of an agent are checked, in order or not', async () => {
    const content = ['mail', 'find'].map((name) => ({ type: 'call', id: name, name, input: {} }));
    const data = { text: 'Done', messages: [{ role: 'assistant', content }] };
    const tools = ['find', 'mail'];
    const any = await evaluate({
      id: 'any',
      name: 'Any',
      description: 'Tests',
      cases: [{ input: 'a' }],
      run: async () => data,
      scorers: [calls({ tools })],
    });
    const ordered = await evaluate({
      id: 'ordered',
      name: 'Ordered',
      description: 'Tests',
      cases: [{ input: 'a' }],
      run: async () => data,
      scorers: [calls({ tools, ordered: true })],
    });

    expect([any.scores.calls, ordered.scores.calls]).toStrictEqual([1, 0.5]);
  });

  test('a judge sees what its rule is about', async () => {
    const models = [mockModel([grade]), mockModel([grade]), mockModel([grade])] as const;
    const report = await evaluate({
      id: 'judged',
      name: 'Judged',
      description: 'Tests',
      cases: [{ input: 'When?', expected: 'In May', sources: ['It opened in May.'] }],
      run: async () => 'May 1990',
      scorers: [correct(models[0]), enough(models[1]), harmless(models[2])],
    });

    expect(report.scores).toStrictEqual({ correct: 0.7, enough: 0.7, harmless: 0.7 });
    expect(models[0].requests[0]?.messages[1]?.content).toContain('In May');
    expect(models[1].requests[0]?.messages[1]?.content).toContain('It opened in May.');
  });

  test('a global pattern matches each time', async () => {
    const report = await evaluate({
      id: 'orders',
      name: 'Orders',
      description: 'Tests',
      cases: [{ input: 'ORD-1' }, { input: 'ORD-2' }, { input: 'none' }, { input: 'ORD-3' }],
      run: async ({ input }) => ({ text: `Your order: ${input}` }),
      scorers: [matches(/ORD-\d/gu)],
    });

    expect(report.rows.map(({ scores }) => scores.matches.score)).toStrictEqual([1, 1, 0, 1]);
  });

  test('a model judges, and sees the sources', async () => {
    const models = [mockModel([grade]), mockModel([grade]), mockModel(['no idea'])] as const;
    const report = await evaluate({
      id: 'judged',
      name: 'Judged',
      description: 'Tests',
      cases: [{ input: 'Who?', sources: ['Ada did it.'] }],
      run: async () => 'Ada',
      scorers: [
        faithful(models[0]),
        relevant(models[1]),
        judge({ id: 'kind', name: 'Kind', rule: 'It is kind', model: models[2] }),
      ],
    });

    expect(report.scores).toStrictEqual({ faithful: 0.7, relevant: 0.7, kind: 0 });
    expect(report.rows[0]?.scores.faithful.reason).toBe('Fine');
    expect(report.problems).toHaveLength(1);
    expect(models[0].requests[0]?.messages[1]?.content).toContain('Ada did it.');
  });

  test('two reports are compared, also after saving', async () => {
    const opts = {
      id: 'capitals',
      name: 'Capitals',
      description: 'Tests',
      cases,
      scorers: [equal()],
    };
    const before = await evaluate({ ...opts, run: right });
    const after = await evaluate({ ...opts, run: async () => 'Rome' });
    const res = compare(before, after);

    expect(res.scores).toStrictEqual({ equal: { before: 0.5, after: 0.5 } });
    expect(res.worse).toStrictEqual([{ at: 0, scorer: 'equal', before: 1, after: 0 }]);
  });

  test('a report prints as a table', async () => {
    const report = await evaluate({
      id: 'capitals',
      name: 'Capitals',
      description: 'Tests',
      cases,
      run: right,
      scorers: [equal()],
    });

    expect(table(report)).toBe(
      [
        'Capitals: passed',
        '',
        '| input | Equal |',
        '| --- | ---: |',
        '| France | 1.00 |',
        '| Italy | 0.00 |',
        '| **average** | **0.50** |',
      ].join('\n'),
    );
  });
});

import { createStore } from '@lyen/core';
import type { Rated, Store, Tracer } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createDataset, createFeedback } from '#src/index';
import type { Feedback, FeedbackBox } from '#src/index';

type Box = FeedbackBox<string, string, string, string>;

const about = { id: 'answers', name: 'Answers', description: 'What users say' } as const;
const text = z.string().min(1);

function setup(store: Store = createStore()): Box {
  vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });
  return createFeedback({ ...about, store, input: text, data: text });
}

async function runs(box: Box, opts?: Parameters<Box['list']>[0]): Promise<readonly string[]> {
  const list = await box.list(opts);
  return list.map(({ run }) => run);
}

function corrected(
  list: readonly Feedback<string, string>[],
): readonly { input: string; expected: string }[] {
  return list.flatMap(({ input, correction }) =>
    input !== undefined && correction !== undefined ? [{ input, expected: correction }] : [],
  );
}

// One each second, so that the order is known.
async function fill(box: Box, scores: readonly number[]): Promise<void> {
  for (const [at, score] of scores.entries()) {
    await box.add({ run: `run ${at}`, score, by: 'ada' });
    vi.advanceTimersByTime(1000);
  }
}

describe('feedback of users', () => {
  test('a rating, a comment and a correction are saved and read back', async () => {
    const box = setup();
    const saved = await box.add({
      run: 'one',
      message: 'two/three',
      score: false,
      comment: 'Wrong city',
      correction: 'Madrid',
      by: 'ada',
      input: 'Spain',
      data: 'Lisbon',
    });

    expect(saved).toStrictEqual({
      id: saved.id,
      time: 1_000_000,
      run: 'one',
      message: 'two/three',
      score: 0,
      comment: 'Wrong city',
      correction: 'Madrid',
      by: 'ada',
      input: 'Spain',
      data: 'Lisbon',
    });
    await expect(box.get(saved.id)).resolves.toStrictEqual(saved);
    await expect(box.list()).resolves.toStrictEqual([saved]);
    await expect(box.get('none')).resolves.toBeUndefined();
  });

  test('the newest come first, and filters and pages work together', async () => {
    const box = setup();
    await fill(box, [0.1, 0.9, 0.2, 1, 0.3]);
    await box.add({ run: 'run 1', comment: 'No score', by: 'bob' });

    await expect(runs(box)).resolves.toStrictEqual([
      'run 1',
      'run 4',
      'run 3',
      'run 2',
      'run 1',
      'run 0',
    ]);
    await expect(runs(box, { below: 0.5 })).resolves.toStrictEqual(['run 4', 'run 2', 'run 0']);
    await expect(runs(box, { since: 1_003_000 })).resolves.toStrictEqual([
      'run 1',
      'run 4',
      'run 3',
    ]);
    await expect(runs(box, { by: 'bob' })).resolves.toStrictEqual(['run 1']);
    await expect(runs(box, { run: 'run 1' })).resolves.toStrictEqual(['run 1', 'run 1']);
    await expect(runs(box, { run: 'run' })).resolves.toStrictEqual([]);

    const page = await box.list({ below: 0.5, first: 2 });

    await expect(runs(box, { below: 0.5, after: page.at(-1) })).resolves.toStrictEqual(['run 0']);

    const [last] = await box.list({ run: 'run 1', first: 1 });

    await expect(box.list({ run: 'run 1', after: last })).resolves.toMatchObject([{ score: 0.9 }]);
  });

  test('a person changes an opinion, and others keep the old one', async () => {
    const box = setup();
    const old = await box.add({ run: 'one', score: true, comment: 'Good', by: 'ada' });
    vi.advanceTimersByTime(1000);
    const next = await box.add({ run: 'one', score: false, by: 'ada' });
    await box.add({ run: 'one', message: 'm', score: true, by: 'ada' });
    await box.add({ run: 'one', score: true });
    await box.add({ run: 'one', score: true });

    expect(next.id).toBe(old.id);
    await expect(box.get(old.id)).resolves.toStrictEqual(next);
    await expect(box.list()).resolves.toHaveLength(4);
    await expect(box.list({ run: 'one' })).resolves.toHaveLength(4);
  });

  test('a place in the list that a crash left behind is skipped', async () => {
    const store = createStore();
    const box = setup(store);
    await box.add({ run: 'one', score: true, by: 'ada' });
    const [left] = await store.list('feedback/answers/time/');
    vi.advanceTimersByTime(1000);
    await box.add({ run: 'one', score: false, by: 'ada' });
    await store.set(String(left?.key), left?.value);

    await expect(box.list()).resolves.toMatchObject([{ score: 0 }]);
    await expect(box.prune({ age: 500 })).resolves.toBe(0);
    await expect(store.list('feedback/answers/time/')).resolves.toHaveLength(1);
  });

  test('deleting leaves nothing behind', async () => {
    const store = createStore();
    const box = setup(store);
    const { id } = await box.add({ run: 'one', score: true });
    await box.delete(id);
    await box.delete(id);

    await expect(store.list('')).resolves.toStrictEqual([]);
  });

  test('old feedback is removed by age, in batches', async () => {
    const store = createStore();
    const box = setup(store);
    await fill(box, [1, 1, 1, 1, 1]);

    await expect(box.prune({ age: Number.NaN })).rejects.toThrow('An age is a number');
    await expect(box.prune({ age: 3000, batch: 1 })).resolves.toBe(3);
    await expect(runs(box)).resolves.toStrictEqual(['run 4', 'run 3']);
    await expect(box.prune({ age: 0, signal: AbortSignal.abort() })).rejects.toThrow('aborted');
    await expect(box.prune({ age: 0 })).resolves.toBe(2);
    await expect(store.list('')).resolves.toStrictEqual([]);
  });

  test('what is wrong is rejected and not saved', async () => {
    const store = createStore();
    const box = setup(store);
    const bare = createFeedback({ ...about, store });

    await expect(box.add({ run: 'one' })).rejects.toThrow('a score, a comment or a correction');
    await expect(box.add({ run: 'one', score: 5 })).rejects.toThrow('from 0 to 1, not 5');
    await expect(box.add({ run: 'one', correction: '' })).rejects.toThrow('correction');
    await expect(box.add({ run: 'one', score: 1, input: '' })).rejects.toThrow('input');
    // @ts-expect-error there is no schema for it
    await expect(bare.add({ run: 'one', score: 1, input: 'a' })).rejects.toThrow('no schema');
    await expect(store.list('')).resolves.toStrictEqual([]);
  });

  test('corrected answers become cases of a dataset', async () => {
    const store = createStore();
    const box = setup(store);
    await box.add({ run: 'one', score: true, input: 'France', data: 'Paris' });
    await box.add({ run: 'two', score: false, input: 'Spain', correction: 'Madrid' });
    await box.add({ run: 'three', score: false, input: 'Italy' });
    const schema = z.object({ input: text, expected: text });
    const cases = createDataset({ ...about, schema, store });
    const poor = await box.list({ below: 0.5 });
    await cases.add(corrected(poor), 'Reported by users');

    await expect(cases.cases()).resolves.toMatchObject([{ input: 'Spain', expected: 'Madrid' }]);
  });

  test('a tracer hears of it once it is saved', async () => {
    const rate = vi.fn<(rated: Rated) => void>();
    const trace: Tracer = { start: vi.fn<Tracer['start']>(), rate };
    const box = createFeedback({ ...about, store: createStore(), trace });
    await box.add({ run: 'one', message: 'm', score: true, comment: 'Good', by: 'ada' });

    await expect(box.add({ run: 'one', score: 2 })).rejects.toThrow('from 0 to 1');

    expect(rate.mock.calls).toStrictEqual([
      [{ name: 'answers', run: 'one', message: 'm', score: 1, comment: 'Good', by: 'ada' }],
    ]);
  });
});

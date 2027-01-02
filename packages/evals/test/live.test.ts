import { setTimeout } from 'node:timers/promises';
import { createKit, createStore, mockModel } from '@lyen/core';
import type { Store } from '@lyen/core';
import { pino } from 'pino';
import { describe, expect, test } from 'vitest';
import { createMonitor, relevant } from '#src/index';
import type { Scorer } from '#src/index';

const log = pino({ enabled: false });
const about = { id: 'quality', name: 'Quality', description: 'Tests' } as const;
const size: Scorer<{ data: number }, 'size'> = {
  id: 'size',
  name: 'Size',
  description: 'Is large',
  score: ({ data }) => data,
};

describe('monitor', () => {
  test('scores the runs of an app and keeps what they said', async () => {
    const { agent, start } = createKit<object>();
    const store = createStore();
    const judge = mockModel([JSON.stringify({ reason: 'Fine', score: 7 })]);
    const chat = agent({ ...about, id: 'chat', model: mockModel(['Paris']), instructions: '' });
    const app = start({ agents: { chat }, log });
    const quality = createMonitor({ ...about, scorers: [relevant(judge)], store, log });
    app.watch('chat', quality.add);

    await app.run('chat', 'The capital of France?', { id: 'one' });
    await quality.idle();
    const [item] = await quality.list();

    await expect(quality.get('one')).resolves.toStrictEqual(item);
    await expect(quality.get('two')).resolves.toBeUndefined();
    expect(item).toMatchObject({
      run: 'one',
      input: 'The capital of France?',
      data: { text: 'Paris' },
      scores: { relevant: { score: 0.7, reason: 'Fine' } },
    });
    await expect(quality.average()).resolves.toStrictEqual({ relevant: { score: 0.7, count: 1 } });
  });

  test('scores about the share that was asked for, and the same runs in every process', async () => {
    const stores = [createStore(), createStore()];
    const runs = await Promise.all(
      stores.map(async (store) => {
        const quality = createMonitor({ ...about, scorers: [size], share: 0.3, store, log });
        for (let at = 0; at < 500; at += 1) {
          quality.add({ id: `run ${at}`, data: 1 });
        }
        await quality.idle();
        const list = await quality.list({ first: 500 });
        return list.map(({ run }) => run).toSorted();
      }),
    );

    expect(runs[0]?.length).toBeGreaterThan(110);
    expect(runs[0]?.length).toBeLessThan(190);
    expect(runs[1]).toStrictEqual(runs[0]);
  });

  test('a run that is scored again has its newest scores, also once the first are gone', async () => {
    const store = createStore();
    const quality = createMonitor({ ...about, scorers: [size], keep: 20, store, log });
    quality.add({ id: 'one', data: 0.1 });
    await quality.idle();
    await setTimeout(40);
    quality.add({ id: 'one', data: 0.9 });
    await quality.idle();

    await expect(quality.list()).resolves.toHaveLength(1);
    await expect(quality.get('one')).resolves.toMatchObject({ scores: { size: { score: 0.9 } } });
  });

  test('a scorer that fails is left out of the averages', async () => {
    const odd: Scorer<unknown, 'odd'> = { ...size, id: 'odd', score: () => 7 };
    const quality = createMonitor({ ...about, scorers: [size, odd], store: createStore(), log });
    quality.add({ id: 'one', data: 1 });
    quality.add({ id: 'two', data: 0.5 });
    await quality.idle();

    await expect(quality.average()).resolves.toStrictEqual({ size: { score: 0.75, count: 2 } });
    await expect(quality.average({ since: Date.now() + 1000 })).resolves.toStrictEqual({});
  });

  test('scores only so many runs at once, and skips some when too many wait', async () => {
    const now = { active: 0, most: 0 };
    const slow: Scorer<unknown, 'slow'> = {
      ...size,
      id: 'slow',
      score: async () => {
        now.active += 1;
        now.most = Math.max(now.most, now.active);
        await Promise.resolve();
        now.active -= 1;
        return 1;
      },
    };
    const quality = createMonitor({
      ...about,
      scorers: [slow],
      limit: 2,
      store: createStore(),
      log,
    });
    for (let at = 0; at < 1100; at += 1) {
      quality.add({ id: `run ${at}` });
    }
    await quality.idle();

    expect(now).toStrictEqual({ active: 0, most: 2 });
    await expect(quality.average()).resolves.toStrictEqual({ slow: { score: 1, count: 1002 } });
  });

  test('pages through the runs, and can leave out what they said', async () => {
    const quality = createMonitor({
      ...about,
      scorers: [size],
      samples: false,
      store: createStore(),
      log,
    });
    for (const id of ['a', 'b/1', 'c']) {
      quality.add({ id, data: 1 });
      await quality.idle();
      await setTimeout(2);
    }
    const first = await quality.list({ first: 2 });
    const rest = await quality.list({ first: 2, after: first.at(-1) });

    expect([first, rest].map((list) => list.map(({ run }) => run))).toStrictEqual([
      ['c', 'b/1'],
      ['a'],
    ]);
    expect(first[0]).not.toHaveProperty('input');
    expect(first[0]).not.toHaveProperty('data');
  });

  test('old scores are removed, and a store that fails disturbs nobody', async () => {
    const store = createStore();
    const broken: Store = {
      ...store,
      set: async () => {
        throw new Error('offline');
      },
    };
    const quality = createMonitor({ ...about, scorers: [size], keep: 20, store, log });
    quality.add({ id: 'old', data: 1 });
    await quality.idle();
    await setTimeout(40);
    quality.add({ id: 'new', data: 1 });
    await quality.idle();
    const other = createMonitor({ ...about, id: 'other', scorers: [size], store: broken, log });
    other.add({ id: 'one', data: 1 });
    await other.idle();

    await expect(quality.list()).resolves.toMatchObject([{ run: 'new' }]);
    await expect(quality.get('new')).resolves.toMatchObject({ scores: { size: { score: 1 } } });
    await expect(quality.get('old')).resolves.toBeUndefined();
    await expect(store.list('scored/')).resolves.toHaveLength(1);
    await expect(other.list()).resolves.toStrictEqual([]);
  });
});

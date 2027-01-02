import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createArchive, createHistory, createKit } from '#src/index';
import type { History, HistoryOptions, PastDetails, PastRun } from '#src/index';
import { log } from '#test/log';

const { tool, start } = createKit();

const about = { name: 'Test', description: 'Tests' };

const echo = tool({
  id: 'echo',
  ...about,
  input: z.unknown(),
  needs: [],
  run: async ({ input }) => input,
});

const broken = tool({
  id: 'broken',
  ...about,
  input: z.unknown(),
  needs: [],
  run: async () => {
    throw new Error('ada@example.com is unknown');
  },
});

const tools = { echo, broken };

function remember(opts: Partial<HistoryOptions> = {}): History {
  return createHistory({ archive: createArchive(), log, ...opts });
}

function past(id: string, time: number): PastRun {
  return { id, name: 'echo', kind: 'tool', status: 'done', began: time, time };
}

// What is kept of a value that a run returned.
async function kept(content: HistoryOptions['content'], input: unknown): Promise<unknown> {
  const history = remember({ content: content ?? true });
  const id = crypto.randomUUID();
  await start({ tools, history, log }).run('echo', input, { id });
  const run = await history.get(id);
  return run?.data;
}

// The newest run, with all that is kept of it.
async function newest(history: History): Promise<PastDetails | undefined> {
  const [run] = await history.list();
  return history.get(run?.id ?? '');
}

describe('what a history keeps', () => {
  test('is no content by default', async () => {
    const history = remember();
    const id = crypto.randomUUID();
    await start({ tools, history, log }).run('echo', 'secret', { id });

    expect(JSON.stringify(await history.get(id))).not.toContain('secret');
  });

  test('is plain data, with long texts cut and bytes only counted', async () => {
    const bytes = new Uint8Array(3);
    const seen = await kept(true, {
      bytes,
      buffer: Buffer.from('abcd'),
      big: 1n,
      date: new Date(0),
      zero: 'a\0b',
      half: '\uD800',
      long: 'x'.repeat(3e4),
    });

    expect(seen).toMatchObject({
      bytes: '(3 bytes)',
      buffer: '(4 bytes)',
      big: '1',
      date: '1970-01-01T00:00:00.000Z',
      zero: 'ab',
      half: '�',
      long: `${'x'.repeat(20_000)}… (30000 characters)`,
    });
  });

  test('has every text changed by a function, also that of an error', async () => {
    const history = remember({ content: (text) => text.replaceAll(/\S+@\S+/gu, '[mail]') });
    const app = start({ tools, history, log });
    await Promise.allSettled([app.run('broken', { to: ['ada@example.com'] })]);
    const all = await newest(history);

    expect(all).toMatchObject({ input: { to: ['[mail]'] }, error: '[mail] is unknown' });
    expect(all?.steps).toMatchObject([{ input: { to: ['[mail]'] }, error: '[mail] is unknown' }]);
  });

  test('is nothing that the function fails on, or that is no data', async () => {
    const loop: { self?: unknown } = {};
    loop.self = loop;

    await expect(kept(true, loop)).resolves.toBeUndefined();
    await expect(
      kept(() => {
        throw new Error('No');
      }, 'secret'),
    ).resolves.toBeUndefined();
  });

  test('is removed for a run, a person or a conversation, and by age', async () => {
    const archive = createArchive();
    const history = remember({ archive });
    const now = Date.now();
    const many = [...Array.from({ length: 1200 }).keys()].map((at) => past(String(at), now - 5000));
    await archive.save({
      runs: [...many, past('new', now), { ...past('own', now), user: 'ada' }],
      steps: [],
    });
    await history.delete({ user: 'ada' });

    await expect(history.prune({ age: 1000 })).resolves.toBe(1200);
    await expect(history.list()).resolves.toMatchObject([{ id: 'new' }]);
    await expect(history.prune({ age: -1 })).rejects.toThrow('An age is');
  });

  test('goes by itself once it is too old', async () => {
    const archive = createArchive();
    await archive.save({
      runs: [past('old', Date.now() - 5000), past('new', Date.now())],
      steps: [],
    });
    const history = remember({ archive, keep: 1000 });
    await start({ tools, history, log }).run('echo', 1, { id: 'own' });

    await vi.waitFor(async () => {
      await expect(history.get('old')).resolves.toBeUndefined();
    });

    await expect(history.count()).resolves.toStrictEqual({ done: 2 });
    expect(() => remember({ keep: -1 })).toThrow('An age is');
  });

  test('can be added up, and wrong times are an error', async () => {
    const history = remember();
    const app = start({ tools, history, log });
    await Promise.allSettled([app.run('echo', 1), app.run('echo', 2), app.run('broken', 1)]);

    await expect(history.totals({ by: 'name' })).resolves.toMatchObject([
      { key: 'echo', count: 2, failed: 0 },
      { key: 'broken', count: 1, failed: 1 },
    ]);
    await expect(history.totals({ every: 0.5 })).rejects.toThrow('whole number');
  });
});

import { mockModel } from '@lyen/core';
import { describe, expect, test } from 'vitest';
import { evaluate, faithful, found, ranked } from '#src/index';

const about = { id: 'search', name: 'Search', description: 'Tests' };

async function rate(
  hits: readonly string[],
  docs: readonly string[],
): Promise<{ found: number; ranked: number }> {
  const report = await evaluate({
    ...about,
    cases: [{ input: 'a', docs }],
    run: async () => hits.map((doc) => ({ doc, text: 'Text' })),
    scorers: [found(), ranked()],
  });
  return report.scores;
}

describe('search scorers', () => {
  test('found is the share of the right documents', async () => {
    await expect(rate(['a', 'x'], ['a', 'b'])).resolves.toMatchObject({ found: 0.5 });
    await expect(rate(['b', 'a'], ['a', 'b'])).resolves.toMatchObject({ found: 1 });
  });

  test('ranked is higher if the right documents come first', async () => {
    await expect(rate(['a', 'b', 'x'], ['a', 'b'])).resolves.toMatchObject({ ranked: 1 });
    await expect(rate(['x', 'a'], ['a'])).resolves.toMatchObject({ ranked: 0.5 });

    // 1 for the first, 2 of 3 for the second.
    const { ranked: mixed } = await rate(['a', 'x', 'b'], ['a', 'b']);

    expect(mixed).toBeCloseTo((1 + 2 / 3) / 2);
  });

  test('a document that is missing lowers ranked too', async () => {
    await expect(rate(['a'], ['a', 'b'])).resolves.toStrictEqual({ found: 0.5, ranked: 0.5 });
  });

  test('several pieces of one document count once', async () => {
    await expect(rate(['a', 'a', 'a', 'b'], ['a', 'b', 'b'])).resolves.toStrictEqual({
      found: 1,
      ranked: 1,
    });
  });

  test('nothing to find is only right if nothing was found', async () => {
    await expect(rate([], [])).resolves.toStrictEqual({ found: 1, ranked: 1 });
    await expect(rate(['x'], [])).resolves.toStrictEqual({ found: 1, ranked: 0 });
    await expect(rate([], ['a'])).resolves.toStrictEqual({ found: 0, ranked: 0 });
  });

  test('the reason names what is missing', async () => {
    const report = await evaluate({
      ...about,
      cases: [{ input: 'a', docs: ['a', 'b'] }],
      run: async () => [{ doc: 'a' }],
      scorers: [found()],
    });

    expect(report.rows[0]?.scores.found.reason).toBe('Missing: b');
  });

  test('a judge reads the sources that the run found', async () => {
    const model = mockModel([JSON.stringify({ reason: 'Fine', score: 10 })]);
    const report = await evaluate({
      ...about,
      cases: [{ input: 'When?' }],
      run: async () => ({ text: 'In May', sources: ['It opened in May.'] }),
      scorers: [faithful(model)],
    });

    expect(report.scores).toStrictEqual({ faithful: 1 });
    expect(model.requests[0]?.messages[1]?.content).toContain('It opened in May.');
  });
});

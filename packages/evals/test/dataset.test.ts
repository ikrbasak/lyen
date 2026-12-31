import { createStore } from '@lyen/core';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { compare, createDataset, equal, evaluate } from '#src/index';
import type { Dataset } from '#src/index';

type Case = { input: string; expected: string };

const about = { id: 'capitals', name: 'Capitals', description: 'Tests' } as const;
const schema = z.object({ input: z.string(), expected: z.string().min(1) });
const cases = [
  { input: 'France', expected: 'Paris' },
  { input: 'Italy', expected: 'Rome' },
];

function setup(): Dataset<Case, Case> {
  return createDataset({ ...about, schema, store: createStore() });
}

async function inputs(data: Dataset<Case, Case>, version?: number): Promise<readonly string[]> {
  const list = await data.cases(version === undefined ? {} : { version });
  return list.map(({ input }) => input);
}

describe('dataset', () => {
  test('each change makes a version, and older ones can still be read', async () => {
    const data = setup();
    await data.add(cases, 'The first two');
    const [first, second] = await data.cases();
    await data.set(String(first?.id), { input: 'Spain', expected: 'Madrid' });
    await data.delete(String(second?.id));

    await expect(inputs(data)).resolves.toStrictEqual(['Spain']);
    await expect(inputs(data, 2)).resolves.toStrictEqual(['Spain', 'Italy']);
    await expect(inputs(data, 1)).resolves.toStrictEqual(['France', 'Italy']);
    await expect(data.versions()).resolves.toMatchObject([
      { version: 1, note: 'The first two' },
      { version: 2 },
      { version: 3 },
    ]);
  });

  test('changes at the same time are all kept', async () => {
    const data = setup();
    const versions = await Promise.all(cases.map(async (item) => data.add([item])));
    const found = await inputs(data);

    expect(new Set(versions)).toStrictEqual(new Set([1, 2]));
    expect(found.toSorted()).toStrictEqual(['France', 'Italy']);
  });

  test('wrong cases, ids and versions are errors and change nothing', async () => {
    const data = setup();
    const wrong = { input: 'France', expected: '' };

    await expect(data.add([wrong])).rejects.toThrow('A case of "capitals" is invalid');
    await expect(data.delete('none')).rejects.toThrow('There is no case "none"');
    await expect(data.cases({ version: 1 })).rejects.toThrow('There is no version 1');
    await expect(data.versions()).resolves.toStrictEqual([]);
  });

  test('reports of different versions are compared by the cases they share', async () => {
    const data = setup();
    await data.add(cases);
    const base = { ...about, scorers: [equal()] };
    const before = await evaluate({
      ...base,
      cases: await data.cases(),
      run: async ({ expected }) => expected,
    });
    const [first, second] = await data.cases();
    await data.delete(String(first?.id));
    await data.add([{ input: 'Spain', expected: 'Madrid' }]);
    const after = await evaluate({ ...base, cases: await data.cases(), run: async () => 'Madrid' });

    expect(compare(before, after)).toStrictEqual({
      scores: { equal: { before: 1, after: 0 } },
      worse: [{ at: 0, id: second?.id, scorer: 'equal', before: 1, after: 0 }],
    });
  });
});

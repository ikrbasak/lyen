import { createKit, mockModel } from '@lyen/core';
import { pino } from 'pino';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { calls, evaluate, worked } from '#src/index';
import type { Scorer } from '#src/index';

type Reply = {
  readonly text: string;
  readonly messages: readonly { readonly role: string; readonly content: unknown }[];
};

const about = { id: 'tools', name: 'Tools', description: 'Tests' };
const log = pino({ enabled: false });
const { agent, start, tool } = createKit<{ orders: (id: number) => string }>();

function named(...names: string[]): Reply {
  const content = names.map((name) => ({ type: 'call', id: name, name, input: {} }));
  return { text: 'Done', messages: [{ role: 'assistant', content }] };
}

function orders(id: number): string {
  if (id === 2) {
    throw new Error('offline');
  }
  return 'sent';
}

async function rate(
  scorer: Scorer<{ data: Reply }>,
  data: Reply,
): Promise<{ score: number; reason?: string } | undefined> {
  const report = await evaluate({
    ...about,
    cases: [{ input: 'a' }],
    run: async () => data,
    scorers: [scorer],
  });
  return report.rows[0]?.scores[scorer.id];
}

describe('tool scorers', () => {
  test('a tool that must not be called makes the score 0', async () => {
    const scorer = calls({ tools: ['find'], never: ['refund'] });

    await expect(rate(scorer, named('find'))).resolves.toMatchObject({ score: 1 });
    await expect(rate(scorer, named('find', 'refund'))).resolves.toStrictEqual({
      score: 0,
      reason: 'Must not be called: refund. Called: find, refund',
    });
  });

  test('more calls than allowed make the score 0', async () => {
    await expect(rate(calls({ max: 2 }), named('find', 'find'))).resolves.toMatchObject({
      score: 1,
    });
    await expect(rate(calls({ max: 0 }), named())).resolves.toMatchObject({ score: 1 });
    await expect(rate(calls({ max: 0 }), named('find'))).resolves.toStrictEqual({
      score: 0,
      reason: 'More than 0 calls. Called: find',
    });
  });

  test('each case can name its own tools', async () => {
    const report = await evaluate({
      ...about,
      cases: [
        { input: 'find', tools: ['find'] },
        { input: 'find', tools: ['find', 'mail'] },
        { input: 'mail', tools: ['find'] },
      ],
      run: async ({ input }) => named(input),
      scorers: [calls()],
    });

    expect(report.rows.map(({ scores }) => scores.calls.score)).toStrictEqual([1, 0.5, 0]);
  });

  test('the calls of a real agent that failed are found', async () => {
    const find = tool({
      id: 'find',
      name: 'Find',
      description: 'Finds an order',
      input: z.object({ id: z.number() }),
      needs: ['orders'],
      run: async ({ input, deps }) => deps.orders(input.id),
    });
    const model = mockModel([
      [
        { name: 'find', input: { id: 1 } },
        { name: 'find', input: { id: 2 } },
      ],
      'Done',
    ]);
    const clerk = agent({
      id: 'clerk',
      name: 'Clerk',
      description: 'Knows orders',
      model,
      instructions: 'Help.',
      tools: { find },
    });
    const app = start({ agents: { clerk }, deps: { orders }, log });

    await expect(rate(worked(), await app.run('clerk', 'Hi'))).resolves.toStrictEqual({
      score: 0.5,
      reason: 'Failed: find',
    });
  });

  test('a call without a result did not work, and no calls are fine', async () => {
    await expect(rate(worked(), named('find'))).resolves.toMatchObject({ score: 0 });
    await expect(rate(worked(), named())).resolves.toStrictEqual({ score: 1 });
  });
});

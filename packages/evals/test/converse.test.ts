import { mockModel } from '@lyen/core';
import type { Message } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import { actor, calls, converse, evaluate, reached } from '#src/index';
import type { Said } from '#src/index';

async function echo(text: string): Promise<Said> {
  return `You said ${text}`;
}

function forever(): string {
  return 'Why?';
}

describe('conversations', () => {
  test('says fixed messages in one thread', async () => {
    const say = vi.fn<(text: string, opts: { thread: string }) => Promise<Said>>(echo);
    const res = await converse({ user: ['a', 'b'], say });

    expect(res).toMatchObject({ done: true, messages: [] });
    expect(res.text).toBe('User: a\n\nAssistant: You said a\n\nUser: b\n\nAssistant: You said b');
    expect(say.mock.calls.map(([, { thread }]) => thread)).toStrictEqual([res.thread, res.thread]);
  });

  test('an actor reacts to the answers until it is done', async () => {
    const model = mockModel([
      JSON.stringify({ done: false, text: 'Order 7' }),
      JSON.stringify({ done: true, text: '' }),
    ]);
    const user = actor({ model, goal: 'Get a refund' });
    const res = await converse({ first: 'Hi', user, say: echo });

    expect(res.turns.map((turn) => turn.user)).toStrictEqual(['Hi', 'Order 7']);
    expect(res).toHaveProperty('done', true);
    expect(JSON.stringify(model.requests[1])).toContain('You said Order 7');
  });

  test('ends at the most turns, when it aborts, and when the actor makes no sense', async () => {
    const user = actor({ model: mockModel(['{}']), goal: 'Get a refund' });
    const signal = AbortSignal.abort(new Error('enough'));

    await expect(converse({ user: forever, say: echo, max: 3 })).resolves.toMatchObject({
      done: false,
      turns: { length: 3 },
    });
    await expect(converse({ user: forever, say: echo, signal })).rejects.toThrow('enough');
    await expect(converse({ user, say: echo })).rejects.toThrow('The actor gave no message');
  });

  test('scorers read the whole conversation', async () => {
    const judge = mockModel([JSON.stringify({ reason: 'Paid back', score: 10 })]);
    const content = [{ type: 'call', id: 'one', name: 'refund', input: {} }] as const;
    const messages: readonly Message[] = [{ role: 'assistant', content }];
    const report = await evaluate({
      id: 'refunds',
      name: 'Refunds',
      description: 'Tests',
      cases: [{ input: 'Hi', goal: 'Get a refund' }],
      run: async ({ input }) =>
        converse({ user: [input, 'Bye'], say: async () => ({ text: 'Done', messages }) }),
      scorers: [reached(judge), calls({ tools: ['refund', 'refund'], ordered: true })],
    });

    expect(report.scores).toStrictEqual({ reached: 1, calls: 1 });
    expect(JSON.stringify(judge.requests[0])).toContain('Get a refund');
    expect(JSON.stringify(judge.requests[0])).toContain('User: Bye');
  });
});

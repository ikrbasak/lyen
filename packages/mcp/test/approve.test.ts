import { createKit, createStore } from '@lyen/core';
import type { RunInfo } from '@lyen/core';
import { Client as Sdk, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { describe, expect, test, vi } from 'vitest';
import { createServer } from '#src/index';
import { listen } from '#test/host';
import { desk, key, offer } from '#test/offer';
import type { Desk } from '#test/offer';
import { log } from '#test/set';

type Raw = {
  readonly requestState?: string | undefined;
  readonly isError?: boolean | undefined;
  readonly inputRequests?: Record<string, { params: { message: string } }>;
};

type Caller = (
  name: string,
  input: Record<string, unknown>,
  more?: {
    state?: string | undefined;
    content?: Record<string, boolean | number>;
    action?: string;
  },
) => Promise<Raw>;

type Opened = {
  readonly as: (user: string, elicitation?: boolean) => Promise<Caller>;
  readonly runs: () => Promise<readonly RunInfo[]>;
};

const pay = { order: '7', cents: 5 };

// Calls by hand, to see and change the state that goes back and forth.
async function open(stack: AsyncDisposableStack, state: Desk): Promise<Opened> {
  const { server, runs } = offer(state, log, { ask: true });
  const host = stack.use(
    await listen(async (request) => {
      const user = request.headers.get('authorization') ?? 'nobody';
      return server.fetch(request, { context: { user }, caller: user });
    }),
  );
  async function as(user: string, elicitation = true): Promise<Caller> {
    const sdk = new Sdk(
      { name: 'test', version: '1.0.0' },
      {
        capabilities: elicitation ? { elicitation: { form: {} } } : {},
        versionNegotiation: { mode: 'auto' },
        inputRequired: { autoFulfill: false },
      },
    );
    const requestInit = { headers: { authorization: user } };
    await sdk.connect(new StreamableHTTPClientTransport(new URL(host.url), { requestInit }));
    stack.defer(async () => sdk.close());
    return async (name, input, { state: old, content, action = 'accept' } = {}) => {
      const answer = { action, ...(content && { content }) };
      const res: Raw = await sdk.callTool(
        {
          name,
          arguments: input,
          ...(old !== undefined && { requestState: old, inputResponses: { answer } }),
        },
        { allowInputRequired: true },
      );
      return res;
    };
  }
  return { as, runs };
}

const yes = { content: { approve: true } };

describe('approval by the caller', () => {
  test('shows what will happen, and does it once', async () => {
    await using stack = new AsyncDisposableStack();
    const state = desk();
    const { as } = await open(stack, state);
    const call = await as('Ada');
    const asked = await call('refund', pay);

    expect(asked.inputRequests?.answer?.params.message).toContain('"cents":5');
    expect(state.calls).toStrictEqual([]);

    const done = await call('refund', pay, { state: asked.requestState, ...yes });

    expect(done).toMatchObject({ content: [{ text: 'Refunded' }] });

    const again = await call('refund', pay, { state: asked.requestState, ...yes });

    expect(again).toMatchObject({ isError: true });
    expect(state.calls).toStrictEqual(['refund 7 5 for Ada']);
  });

  test('takes a state only for the same input, tool and caller, unchanged', async () => {
    await using stack = new AsyncDisposableStack();
    const state = desk();
    const { as } = await open(stack, state);
    const ada = await as('Ada');
    const bob = await as('Bob');
    const { requestState = '' } = await ada('refund', pay);
    const [head, body = '', tag] = requestState.split('.');
    const flipped = `${body.slice(0, -1)}!`;
    const tries = await Promise.all([
      ada('refund', { ...pay, cents: 500_000 }, { state: requestState, ...yes }),
      ada('size', {}, { state: requestState, ...yes }),
      bob('refund', pay, { state: requestState, ...yes }),
      ada('refund', pay, { state: [head, flipped, tag].join('.'), ...yes }),
      ada('refund', pay, { state: '', ...yes }),
    ]);

    expect(tries.map(({ isError }) => isError)).toStrictEqual([true, true, true, true, true]);
    expect(state.calls).toStrictEqual([]);

    const same = { cents: 5, order: '7' };
    await ada('refund', same, { state: requestState, ...yes });

    expect(state.calls).toHaveLength(1);
  });

  test('forgets a question after a while', async () => {
    await using stack = new AsyncDisposableStack();
    const state = desk();
    const { as } = await open(stack, state);
    const call = await as('Ada');
    const { requestState } = await call('refund', pay);
    const later = Date.now() + 601_000;
    using clock = vi.spyOn(Date, 'now').mockReturnValue(later);
    const res = await call('refund', pay, { state: requestState, ...yes });

    expect(clock.mock.calls.length).toBeGreaterThan(0);
    expect(res).toMatchObject({ isError: true });
    expect(state.calls).toStrictEqual([]);
  });

  test('only takes a clear yes', async () => {
    await using stack = new AsyncDisposableStack();
    const state = desk();
    const { as, runs } = await open(stack, state);
    const call = await as('Ada');
    for (const answer of [{ content: { approve: false } }, { action: 'decline' }]) {
      const { requestState } = await call('refund', pay);
      const res = await call('refund', pay, { state: requestState, ...answer });

      expect(res).toMatchObject({ isError: true, content: [{ text: 'This was declined' }] });
    }
    const { requestState } = await call('refund', pay);
    const unclear = await call('refund', pay, { state: requestState });

    expect(unclear.inputRequests).toBeDefined();

    await call('refund', pay, { state: unclear.requestState, action: 'cancel' });

    expect(state.calls).toStrictEqual([]);

    const all = await runs();
    const paused = all.filter(({ status }) => status === 'paused');

    expect(paused).toHaveLength(1);
  });

  test('takes one of many answers at the same moment, also in several processes', async () => {
    await using stack = new AsyncDisposableStack();
    const state = desk();
    const [one, two] = await Promise.all([open(stack, state), open(stack, state)]);
    const calls = await Promise.all([one.as('Ada'), two.as('Ada')]);
    const { requestState } = await calls[0]('refund', pay);
    const rounds = [...calls, ...calls, ...calls, ...calls];
    await Promise.all(
      rounds.map(async (call) => call('refund', pay, { state: requestState, ...yes })),
    );

    expect(state.calls).toHaveLength(1);
  });

  test('asks other questions with a form, each answer once', async () => {
    await using stack = new AsyncDisposableStack();
    const { as } = await open(stack, desk());
    const call = await as('Ada');
    const first = await call('size', {});
    const second = await call('size', {}, { state: first.requestState, content: { size: 4 } });
    const replay = await call('size', {}, { state: first.requestState, content: { size: 9 } });
    const last = await call('size', {}, { state: second.requestState, content: { size: 5 } });

    expect(replay).toMatchObject({ isError: true });
    expect(last).toMatchObject({ content: [{ text: '4 and 5' }] });
  });

  test('does not ask a client that cannot show a question', async () => {
    await using stack = new AsyncDisposableStack();
    const { as } = await open(stack, desk());
    const call = await as('Ada', false);

    const res = await call('refund', pay);

    expect(res).toMatchObject({ isError: true });
    expect(JSON.stringify(res)).toContain('waits for approval');
  });

  test('needs a long key, and to know the caller', async () => {
    const { server } = offer(desk(), log, { ask: true });
    const request = new Request('https://a.b/mcp', { method: 'POST' });

    await expect(server.fetch(request, { context: { user: 'Ada' } })).rejects.toThrow('caller');

    const app = createKit().start({ tools: {}, log });
    const about = { id: 'x', name: 'X', description: 'X', log };

    expect(() =>
      createServer(app, { ...about, ask: { tools: [], store: createStore(), key: 'short' } }),
    ).toThrow('32');
    expect(key.length).toBeGreaterThanOrEqual(32);
  });
});

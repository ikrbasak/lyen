import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createKit, createStore, mockModel } from '#src/index';
import type { Event, Hooks, MockModel, Tool, Turn } from '#src/index';
import { crashed } from '#test/crash';
import { log } from '#test/log';
import { paused } from '#test/pause';

type Deps = { pay: (amount: number) => Promise<string>; audit: (text: string) => void };
type Refund = Tool<Deps, 'pay', z.ZodObject<{ amount: z.ZodNumber }>, string>;

const { tool, agent, guard, start } = createKit<Deps>();
const refund: Refund = tool({
  id: 'refund',
  name: 'Refund',
  description: 'Refunds an order',
  input: z.object({ amount: z.number() }),
  needs: ['pay'],
  approve: ({ input }) => input.amount > 50,
  run: async ({ input, deps }) => deps.pay(input.amount),
});
const about = { id: 'chat', name: 'Chat', description: 'Answers', instructions: '' } as const;

function ask(amount: unknown, name = 'refund'): Turn {
  return [{ name, input: { amount } }];
}

function setup(): Deps {
  return {
    pay: vi.fn<Deps['pay']>(async (amount) => `Paid ${amount}`),
    audit: vi.fn<Deps['audit']>(),
  };
}

function last(model: MockModel, at = -1): unknown {
  return model.requests.at(at)?.messages.at(-1)?.content[0];
}

type Before = NonNullable<Hooks<Deps>['before']>;
type After = NonNullable<Hooks<Deps>['after']>;

const half: Before = ({ call, is }) =>
  is(refund, call) ? { input: { amount: call.input.amount / 2 } } : undefined;

const strict: Before = ({ call, is }) =>
  is(refund, call) && call.input.amount > 100 ? { block: 'Over 100' } : undefined;

const nothing = (): undefined => undefined;

async function broken(): Promise<undefined> {
  throw new Error('No audit');
}

async function stuck(): Promise<undefined> {
  await setTimeout(10_000, undefined, { ref: false });
}

describe('hooks around tool calls', () => {
  test('before can block with a reason, and after hears of it', async () => {
    const model = mockModel([ask(200), 'Sorry']);
    const deps = setup();
    const chat = agent({
      ...about,
      model,
      tools: { refund },
      needs: ['audit'],
      hooks: {
        before: strict,
        after: ({ call, result, deps: { audit }, run, input }) => {
          audit(`${run.path.join('.')} ${call.name} ${call.id} ${String(result.data)}`);
          audit(JSON.stringify(input.messages));
        },
      },
    });
    const events: Event[] = [];
    for await (const event of start({ agents: { chat }, deps, log }).stream('chat', 'Hi')) {
      events.push(event);
    }

    expect(last(model)).toMatchObject({ failed: true, data: 'Over 100' });
    expect(deps.pay).not.toHaveBeenCalled();
    expect(deps.audit).toHaveBeenNthCalledWith(1, 'chat refund 1-0 Over 100');
    expect(deps.audit).toHaveBeenNthCalledWith(2, '[{"role":"user","content":"Hi"}]');
    expect(events.filter(({ path }) => path.length > 1)).toMatchObject([
      { type: 'start', call: '1-0', path: ['chat', 'refund'] },
      { type: 'fail', call: '1-0', error: 'Over 100' },
    ]);
  });

  test('a changed input is what is validated, approved and run', async () => {
    const model = mockModel([ask(80), ask(200), 'Done']);
    const deps = setup();
    const before = vi.fn<Before>(half);
    const chat = agent({ ...about, model, tools: { refund }, hooks: { before } });
    const app = start({ agents: { chat }, deps, log });
    const { id, question } = await paused(app.run('chat', 'Hi'));

    expect(last(model)).toMatchObject({ failed: false, data: 'Paid 40' });
    expect(question).toMatchObject({ type: 'approval', input: { amount: 100 } });
    await expect(app.resume('chat', id, true)).resolves.toMatchObject({ text: 'Done' });
    expect(last(model)).toMatchObject({ data: 'Paid 100' });
    expect(before).toHaveBeenCalledTimes(2);
  });

  test('an invalid input skips before, and one that before makes invalid is not run', async () => {
    const model = mockModel([ask('many'), ask(1), 'Done']);
    const deps = setup();
    const before = vi.fn<Before>(() => ({ input: { amount: 'x' } }));
    const chat = agent({ ...about, model, tools: { refund }, hooks: { before } });
    await start({ agents: { chat }, deps, log }).run('chat', 'Hi');

    expect(last(model, 1)).toMatchObject({ failed: true });
    expect(last(model, 2)).toMatchObject({ failed: true });
    expect(before).toHaveBeenCalledTimes(1);
    expect(deps.pay).not.toHaveBeenCalled();
  });

  test('after changes what the model reads, and guards check that', async () => {
    const model = mockModel([ask(1), 'Done']);
    const upper = guard({
      id: 'upper',
      name: 'Upper',
      description: 'Shouts',
      on: ['result'],
      needs: [],
      check: ({ text }) => ({ text: text.toUpperCase() }),
    });
    const chat = agent({
      ...about,
      model,
      tools: { refund },
      guards: [upper],
      hooks: { after: ({ result }) => ({ data: `${String(result.data)}, thanks` }) },
    });
    await start({ agents: { chat }, deps: setup(), log }).run('chat', 'Hi');

    expect(last(model)).toMatchObject({ data: 'PAID 1, THANKS', failed: false });
  });

  test('a hook that throws hides the result and never lets a call through', async () => {
    const model = mockModel([ask(1), 'Done']);
    const deps = setup();
    const hooks: Hooks<Deps> = {
      before: () => {
        throw new Error('No rules');
      },
    };
    const chat = agent({ ...about, model, tools: { refund }, hooks });
    await start({ agents: { chat }, deps, log }).run('chat', 'Hi');

    expect(last(model)).toMatchObject({ data: 'No rules', failed: true });
    expect(deps.pay).not.toHaveBeenCalled();

    const other = mockModel([ask(1), 'Done']);
    const own = agent({ ...about, model: other, tools: { refund }, hooks: { after: broken } });
    await start({ agents: { own }, deps, log }).run('own', 'Hi');

    expect(last(other)).toMatchObject({ failed: true });
    expect(JSON.stringify(last(other))).toMatch(/refund.*has ended.*No audit/u);
    expect(JSON.stringify(last(other))).not.toContain('Paid');
  });

  test('before runs once for all tries, and not again after a pause', async () => {
    const model = mockModel([ask(200), 'Done']);
    const deps = setup();
    vi.mocked(deps.pay).mockRejectedValueOnce(new Error('offline'));
    const before = vi.fn<Before>(nothing);
    const after = vi.fn<After>(nothing);
    const again = tool({ ...refund, retry: { max: 1 } });
    const chat = agent({ ...about, model, tools: { refund: again }, hooks: { before, after } });
    const app = start({ agents: { chat }, deps, log });
    const { id } = await paused(app.run('chat', 'Hi'));

    expect(after).not.toHaveBeenCalled();

    await app.resume('chat', id, true);

    expect(deps.pay).toHaveBeenCalledTimes(2);
    expect(before).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledTimes(1);
  });

  test('after a crash in after, the tool does not run again', async () => {
    const store = createStore();
    const deps = setup();
    const before = vi.fn<Before>(half);
    const first = agent({
      ...about,
      model: mockModel([ask(8)]),
      tools: { refund },
      hooks: { before, after: stuck },
    });
    void start({ agents: { chat: first }, deps, store, log }).run('chat', 'Hi', { id: 'one' });
    await setTimeout(40);
    const model = mockModel(['Done']);
    const after = vi.fn<After>(nothing);
    const second = agent({ ...about, model, tools: { refund }, hooks: { before, after } });
    const copy = await crashed(store);
    const app = start({ agents: { chat: second }, deps, store: copy, log });
    await app.continue('chat', 'one');

    expect(last(model)).toMatchObject({ data: 'Paid 4', failed: false });
    expect(deps.pay).toHaveBeenCalledTimes(1);
    expect(before).toHaveBeenCalledTimes(1);
    expect(after.mock.calls[0]?.[0].call.input).toStrictEqual({ amount: 4 });
  });

  test('a paused call still needs its approval when the hooks are gone', async () => {
    const store = createStore();
    const deps = setup();
    const one = agent({
      ...about,
      model: mockModel([ask(200)]),
      tools: { refund },
      hooks: { before: half },
    });
    const { id } = await paused(
      start({ agents: { chat: one }, deps, store, log }).run('chat', 'Hi'),
    );
    const model = mockModel(['Done']);
    const two = agent({ ...about, model, tools: { refund } });
    const app = start({ agents: { chat: two }, deps, store, log });

    await expect(paused(app.continue('chat', id))).resolves.toMatchObject({
      question: { type: 'approval', input: { amount: 100 } },
    });

    await app.resume('chat', id, true);

    expect(last(model)).toMatchObject({ data: 'Paid 100' });
  });

  test('a call in the background has its hooks around the real work', async () => {
    const model = mockModel([ask(8), 'Wait', 'Done']);
    const deps = setup();
    const seen: string[] = [];
    const slow = tool({ ...refund, background: true });
    const chat = agent({
      ...about,
      model,
      tools: { refund: slow },
      hooks: {
        before: () => ({ input: { amount: 3 } }),
        after: ({ result }) => {
          seen.push(String(result.data));
          return { data: 'Changed' };
        },
      },
    });
    await start({ agents: { chat }, deps, log }).run('chat', 'Hi');

    expect(seen).toStrictEqual(['Paid 3']);
    expect(JSON.stringify(model.requests.at(-1)?.messages.at(-1))).toContain('Changed');
  });

  test('before can rewrite what another agent is asked', async () => {
    const inner = mockModel(['Yes']);
    const helper = agent({ ...about, id: 'helper', model: inner });
    const model = mockModel([[{ name: 'helper', input: { prompt: 'a', user: 'eve' } }], 'Done']);
    const chat = agent({
      ...about,
      model,
      tools: { helper },
      hooks: {
        before: ({ input }) => ({
          input: { messages: [...input.messages, { role: 'user', content: 'b' }] },
        }),
      },
    });
    await start({ agents: { chat }, log }).run('chat', 'Hi');

    expect(inner.requests[0]?.messages.map(({ content }) => content)).toStrictEqual(['Hi', 'b']);
  });

  test('a tool that does not exist never reaches before', async () => {
    const model = mockModel([ask(1, 'nothing'), 'Done']);
    const before = vi.fn<Before>(nothing);
    const chat = agent({ ...about, model, tools: { refund }, hooks: { before } });
    await start({ agents: { chat }, deps: setup(), log }).run('chat', 'Hi');

    expect(last(model)).toMatchObject({ data: 'Unknown tool: nothing', failed: true });
    expect(before).not.toHaveBeenCalled();
  });

  test('stopping the run while a hook works ends it', async () => {
    const stop = new AbortController();
    const model = mockModel([ask(1), 'Done']);
    const before: Hooks<Deps>['before'] = async ({ signal }) => {
      stop.abort(new Error('stopped'));
      signal.throwIfAborted();
    };
    const chat = agent({ ...about, model, tools: { refund }, hooks: { before } });
    const deps = setup();
    const run = start({ agents: { chat }, deps, log }).run('chat', 'Hi', { signal: stop.signal });

    await expect(run).rejects.toThrow('stopped');
    expect(deps.pay).not.toHaveBeenCalled();
  });
});

import { describe, expect, test } from 'vitest';
import { LimitError, cached, createCache, createKit, mockModel, priced } from '#src/index';
import type { Model, Price, Usage } from '#src/index';
import { log } from '#test/log';

const { tool, agent, start } = createKit();
const about = { id: 'chat', name: 'Chat', description: 'Chats', instructions: 'Help.' } as const;
// A call of `mockModel` has 10 tokens in and 5 out, so it costs 2.
const price: Price = { input: 100_000, output: 200_000 };

function using(usage: Usage): Model {
  const model: Model = {
    id: 'fixed',
    async *stream() {
      yield { type: 'text', text: 'Hi' };
      yield { type: 'finish', reason: 'stop', usage };
    },
  };
  return model;
}

const again = tool({
  id: 'again',
  name: 'Again',
  description: 'Asks for more',
  needs: [],
  input: {
    '~standard': {
      version: 1,
      vendor: 'test',
      validate: (value) => ({ value }),
      jsonSchema: { input: () => ({}), output: () => ({}) },
    },
  },
  run: async () => 'more',
});
const call = [{ name: 'again', input: {} }];

describe('prices', () => {
  test('cached and written tokens have a separate price', async () => {
    const usage = { input: 1000, output: 100, cached: 600, written: 300 };
    const full = { input: 1000, output: 2000, cached: 100, written: 1250 };
    const one = agent({ ...about, model: priced(using(usage), full) });
    const two = agent({ ...about, model: priced(using(usage), { input: 1000, output: 2000 }) });

    const first = await start({ agents: { one }, log }).run('one', 'Hi');
    const second = await start({ agents: { two }, log }).run('two', 'Hi');

    // 100 plain, 600 cached, 300 written and 100 out.
    expect(first.usage.cost).toBeCloseTo(0.735);
    expect(first.usage.written).toBe(300);
    expect(second.usage.cost).toBeCloseTo(1.2);
  });

  test('the cost of all steps is added up, and there is none without a price', async () => {
    const paid = agent({
      ...about,
      model: priced(mockModel([call, 'Done']), price),
      tools: { again },
    });
    const plain = agent({ ...about, id: 'plain', model: mockModel(['Hi']) });
    const app = start({ agents: { paid, plain }, log });

    const res = await app.run('paid', 'Hi');
    const other = await app.run('plain', 'Hi');

    expect(res.usage.cost).toBeCloseTo(4);
    expect(other.usage).not.toHaveProperty('cost');
  });

  test('an agent stops at its limit, and goes on with a new allowance', async () => {
    const model = priced(mockModel([call, call, call, 'Done']), price);
    const chat = agent({ ...about, model, tools: { again }, limit: { cost: 4 } });
    const app = start({ agents: { chat }, log });
    const error: unknown = await app
      .run('chat', 'Hi', { id: 'one' })
      .catch((error_: unknown) => error_);

    expect(error).toBeInstanceOf(LimitError);
    expect(error).toMatchObject({ kind: 'cost', max: 4 });

    const res = await app.continue('chat', 'one');

    expect(res.text).toBe('Done');
    expect(res.usage.cost).toBeCloseTo(8);
  });

  test('a judge counts too', async () => {
    const goal = {
      text: 'Say hello',
      judge: priced(mockModel(['{"reached": true, "missing": ""}']), price),
    };
    const chat = agent({ ...about, model: priced(mockModel(['Hello']), price), goal });

    const res = await start({ agents: { chat }, log }).run('chat', 'Hi');

    expect(res.usage.cost).toBeCloseTo(4);
  });

  test('a limit without a price is an error, not a run without a limit', async () => {
    const chat = agent({ ...about, model: mockModel(['Hi']), limit: { cost: 1 } });

    await expect(start({ agents: { chat }, log }).run('chat', 'Hi')).rejects.toThrow(
      'Agent "chat" has a `limit.cost`, but a model has no price. Wrap it in `priced`',
    );
  });

  test('a kept answer is free, whichever way the two are combined', async () => {
    const cache = createCache();
    const inner = cached(priced(mockModel(['Hi']), price), { cache, ttl: 1000, key: 'inner' });
    const outer = priced(cached(mockModel(['Hi']), { cache, ttl: 1000, key: 'outer' }), price);
    const one = agent({ ...about, id: 'one', model: inner, limit: { cost: 5 } });
    const two = agent({ ...about, id: 'two', model: outer, limit: { cost: 5 } });
    const app = start({ agents: { one, two }, log });
    await app.run('one', 'Hi');
    await app.run('two', 'Hi');

    const first = await app.run('one', 'Hi');
    const second = await app.run('two', 'Hi');

    expect(first.usage).toStrictEqual({ input: 0, output: 0, cached: 0 });
    expect(second.usage.cost).toBe(0);
  });
});

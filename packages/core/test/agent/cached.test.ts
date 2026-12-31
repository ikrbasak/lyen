import { pino } from 'pino';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { cached, createCache, createKit, mockModel } from '#src/index';
import type { Agent, Cache, Model, ModelPart, ModelRequest, Reason } from '#src/index';
import { log } from '#test/log';
import { paused } from '#test/pause';

const { tool, agent, start } = createKit<Record<never, never>>();
const usage = { input: 10, output: 5, cached: 2 };
const free = { input: 0, output: 0, cached: 0 };
const ttl = 60_000;

const base: ModelRequest = {
  messages: [{ role: 'user', content: 'Hi' }],
  tools: [{ name: 'user', description: 'Finds a user', input: { type: 'object' } }],
  choice: 'auto',
  format: undefined,
  settings: { temperature: 0, extra: { openai: { tier: 'flex', store: false } } },
  signal: new AbortController().signal,
};

async function read(model: Model, req: Partial<ModelRequest> = {}): Promise<ModelPart[]> {
  return Array.fromAsync(model.stream({ ...base, ...req }));
}

function fixed(parts: readonly ModelPart[], id = 'fixed'): { model: Model; asked: () => number } {
  let count = 0;
  const model: Model = {
    id,
    async *stream() {
      count += 1;
      yield* parts;
    },
  };
  return { model, asked: () => count };
}

function ended(reason: Reason): ModelPart[] {
  return [
    { type: 'text', text: 'Hello' },
    { type: 'finish', reason, usage },
  ];
}

async function down(): Promise<never> {
  throw new Error('cache is down');
}

function holding(value: unknown): Cache {
  return { ...createCache(), get: async () => value };
}

const lookup = tool({
  id: 'lookup',
  name: 'Lookup',
  description: 'Looks up a user',
  input: z.string(),
  needs: [],
  approve: ({ input }) => input === 'secret',
  run: async ({ input }) => `${input} is an admin`,
});

function chat(
  model: Model | readonly Model[],
  tokens = Infinity,
): Agent<Record<never, never>, never, string> {
  return agent({
    id: 'chat',
    name: 'Chat',
    description: 'Chats',
    model,
    instructions: '',
    tools: { lookup },
    limit: { tokens },
  });
}

describe('cached answers', () => {
  test('a hit streams the same blocks and costs nothing', async () => {
    const { model, asked } = fixed([
      { type: 'reasoning', text: 'Let me ', block: 'r' },
      { type: 'reasoning', text: 'think', block: 'r', meta: { sign: 'x' } },
      { type: 'text', text: 'One', block: 'a' },
      { type: 'text', text: 'Two', block: 'b' },
      { type: 'call', id: 'c1', name: 'user', input: { id: 1 }, meta: { item: 'y' } },
      { type: 'finish', reason: 'calls', usage },
    ]);
    const wrapped = cached(model, { cache: createCache(), ttl });
    await read(wrapped);

    await expect(read(wrapped)).resolves.toStrictEqual([
      { type: 'reasoning', text: 'Let me think', block: '0', meta: { sign: 'x' } },
      { type: 'text', text: 'One', block: '1' },
      { type: 'text', text: 'Two', block: '2' },
      { type: 'call', id: 'c1', name: 'user', input: { id: 1 }, meta: { item: 'y' } },
      { type: 'finish', reason: 'calls', usage: free },
    ]);
    expect(asked()).toBe(1);
    expect(wrapped.id).toBe('fixed');
  });

  test('the order of keys and the signal do not matter', async () => {
    const { model, asked } = fixed(ended('stop'));
    const wrapped = cached(model, { cache: createCache(), ttl });
    await read(wrapped);
    await read(wrapped, {
      settings: { extra: { openai: { store: false, tier: 'flex' } }, temperature: 0 },
      signal: new AbortController().signal,
    });

    expect(asked()).toBe(1);
  });

  test.each<[string, Partial<ModelRequest>]>([
    ['messages', { messages: [{ role: 'user', content: 'Hi!' }] }],
    ['tools', { tools: [] }],
    ['choice', { choice: { tool: 'user' } }],
    ['format', { format: { type: 'object' } }],
    ['settings', { settings: { temperature: 1 } }],
    ['extra', { settings: { temperature: 0, extra: { openai: { tier: 'fast', store: false } } } }],
  ])('other %s are another answer', async (_name, change) => {
    const { model, asked } = fixed(ended('stop'));
    const wrapped = cached(model, { cache: createCache(), ttl });
    await read(wrapped);
    await read(wrapped, change);

    expect(asked()).toBe(2);
  });

  test('another model, key or a time that is over is another answer', async () => {
    const cache = createCache();
    const one = fixed(ended('stop'));
    const two = fixed(ended('stop'), 'other');
    const now = vi.spyOn(Date, 'now').mockReturnValue(0);
    await read(cached(one.model, { cache, ttl }));
    await read(cached(two.model, { cache, ttl }));
    await read(cached(one.model, { cache, ttl, key: 'ada' }));
    await read(cached(one.model, { cache, ttl, key: 'bob' }));
    await read(cached(one.model, { cache, ttl, key: 'bob' }));

    expect([one.asked(), two.asked()]).toStrictEqual([3, 1]);

    now.mockReturnValue(ttl);
    await read(cached(one.model, { cache, ttl }));
    now.mockRestore();

    expect(one.asked()).toBe(4);
  });

  test.each<Reason>(['length', 'filter', 'error', 'other'])(
    'an answer that ends with "%s" is not kept',
    async (reason) => {
      const { model, asked } = fixed(ended(reason));
      const wrapped = cached(model, { cache: createCache(), ttl });
      await read(wrapped);
      await read(wrapped);

      expect(asked()).toBe(2);
    },
  );

  test('an answer without an end is not kept', async () => {
    const { model, asked } = fixed([{ type: 'text', text: 'Hel' }]);
    const wrapped = cached(model, { cache: createCache(), ttl });
    await read(wrapped);
    await read(wrapped);

    expect(asked()).toBe(2);
  });

  test('a failed or aborted answer is not kept', async () => {
    const stop = new AbortController();
    const set = vi.fn<Cache['set']>();
    const failing: Model = {
      id: 'failing',
      async *stream() {
        yield { type: 'text', text: 'Hel' };
        throw new Error('offline');
      },
    };
    const late: Model = {
      id: 'late',
      async *stream() {
        yield* ended('stop');
        stop.abort();
      },
    };
    const opts = { cache: { ...createCache(), set }, ttl };

    await expect(read(cached(failing, opts))).rejects.toThrow('offline');

    await read(cached(late, opts), { signal: stop.signal });

    expect(set).not.toHaveBeenCalled();
  });

  test('a cache that is down is logged, and the model answers', async () => {
    const write = vi.fn<(line: string) => void>();
    const own = pino({ level: 'warn' }, { write });
    const { model } = fixed(ended('stop'));
    const cache: Cache = { get: down, set: down, delete: down };

    await expect(read(cached(model, { cache, ttl, log: own }))).resolves.toStrictEqual(
      ended('stop'),
    );
    expect(write).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenLastCalledWith(expect.stringContaining('cache is down'));
    await expect(read(cached(model, { cache, ttl }))).resolves.toStrictEqual(ended('stop'));
  });

  test('a request that cannot be compared is not kept', async () => {
    const { model, asked } = fixed(ended('stop'));
    const wrapped = cached(model, { cache: createCache(), ttl });
    const settings = { extra: { seen: new Map([['a', 1]]) } };
    await read(wrapped, { settings });
    await read(wrapped, { settings });

    expect(asked()).toBe(2);
  });

  test.each<[string, unknown]>([
    ['a text', 'Hello'],
    ['no blocks', { reason: 'stop' }],
    ['a wrong reason', { reason: 'length', blocks: [{ type: 'text', text: 'Hel' }] }],
    ['a wrong text', { reason: 'stop', blocks: [{ type: 'text', text: 1 }] }],
    ['a wrong call', { reason: 'calls', blocks: [{ type: 'call', id: 'a' }] }],
    ['an unknown block', { reason: 'stop', blocks: [{ type: 'image', text: '' }] }],
  ])('a kept value that is %s is ignored', async (_name, value) => {
    const { model } = fixed(ended('stop'));

    await expect(read(cached(model, { cache: holding(value), ttl }))).resolves.toStrictEqual(
      ended('stop'),
    );
  });

  test('a kept call whose id is already in the conversation is asked for again', async () => {
    const { model, asked } = fixed([
      { type: 'call', id: 'c1', name: 'user', input: 1 },
      { type: 'finish', reason: 'calls', usage },
    ]);
    const wrapped = cached(model, { cache: createCache(), ttl });
    const call = { type: 'call', id: 'c1', name: 'user', input: 1 } as const;
    const messages = [{ role: 'assistant', content: [call] }] as const;
    await read(wrapped, { messages });
    await read(wrapped, { messages });

    expect(asked()).toBe(2);
  });

  test('a repeated run asks nothing, and its limit counts nothing', async () => {
    const model = mockModel([[{ name: 'lookup', input: 'ada' }], 'Ada is an admin']);
    const wrapped = cached(model, { cache: createCache(), ttl });
    await start({ agents: { chat: chat(wrapped) }, log }).run('chat', 'Who?');
    const app = start({ agents: { chat: chat(wrapped, 1) }, log });
    const stream = app.stream('chat', 'Who?');
    const texts = await Array.fromAsync(stream.text());

    await expect(stream.result).resolves.toMatchObject({ steps: 2, usage: free });
    expect(texts).toStrictEqual(['Ada is an admin']);
    expect(model.requests).toHaveLength(2);
  });

  test('it is one of several models, and another takes over when it fails', async () => {
    const broken = mockModel([]);
    const spare = mockModel(['Hello there']);
    const cache = createCache();
    const app = start({
      agents: { chat: chat([broken, spare].map((model) => cached(model, { cache, ttl }))) },
      log,
    });

    await expect(app.run('chat', 'Hi')).resolves.toMatchObject({ text: 'Hello there' });
    await expect(app.run('chat', 'Hi')).resolves.toMatchObject({ text: 'Hello there' });
    expect(spare.requests).toHaveLength(1);
  });

  test('a run goes on after a pause with a kept call', async () => {
    const model = mockModel([[{ name: 'lookup', input: 'secret' }], 'Done']);
    const app = start({
      agents: { chat: chat(cached(model, { cache: createCache(), ttl })) },
      log,
    });
    const first = await paused(app.run('chat', 'Who?'));
    await app.resume('chat', first.id, true);
    const second = await paused(app.run('chat', 'Who?'));

    await expect(app.resume('chat', second.id, true)).resolves.toMatchObject({
      text: 'Done',
      usage: free,
    });
    expect(model.requests).toHaveLength(2);
  });
});

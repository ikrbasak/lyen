import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import { z } from 'zod';
import { createKit, createMemory, createStore, createVectors, mockModel } from '#src/index';
import type {
  Embedder,
  Memory,
  MemoryOptions,
  MockModel,
  Model,
  ModelPart,
  Prompt,
  StoredMemory,
} from '#src/index';
import { crashed } from '#test/crash';
import { log } from '#test/log';

const { agent, tool, start } = createKit();
async function gone(memory: StoredMemory): Promise<void> {
  await memory.delete({ thread: 't' });
}

async function aged(memory: StoredMemory): Promise<void> {
  await memory.prune({ age: 0 });
}

const about = { id: 'chat', name: 'Chat', description: 'Answers', instructions: 'Be kind.' };

// Gives texts about cats and dogs opposite vectors.
const embedder: Embedder = {
  id: 'fake',
  embed: async (list) => list.map((text) => [text.split('cat').length, text.split('dog').length]),
};

// A model that answers only once the gate is open.
function gated(model: Model, gate: Promise<unknown>): Model & { readonly asked: Mock<() => void> } {
  const asked = vi.fn<() => void>();
  return {
    id: 'gated',
    asked,
    async *stream(req): AsyncGenerator<ModelPart> {
      asked();
      await gate;
      yield* model.stream(req);
    },
  };
}

type Setup = {
  readonly memory: Memory;
  readonly run: (input: Prompt) => Promise<unknown>;
};

function setup(
  model: MockModel,
  opts: Omit<MemoryOptions, 'store'> = {},
  memory: Memory = createMemory({ store: createStore(), ...opts }),
): Setup {
  const chat = agent({ ...about, model, memory });
  const app = start({ agents: { chat }, log });
  return { memory, run: async (input) => app.run('chat', input) };
}

function texts(model: MockModel, at: number): unknown[] {
  return (model.requests[at]?.messages ?? []).map(({ content }) => content);
}

describe('memory', () => {
  test('continues a conversation, and keeps others apart', async () => {
    const model = mockModel(['One', 'Two', 'Three']);
    const { run, memory } = setup(model);
    await run({ prompt: 'a', thread: 't/1' });
    await run({ prompt: 'b', thread: 't/1' });
    await run({ prompt: 'c', thread: 't' });

    expect(texts(model, 1)).toMatchObject(['Be kind.', 'a', [{ text: 'One' }], 'b']);
    expect(texts(model, 2)).toStrictEqual(['Be kind.', 'c']);
    await expect(memory.read('t/1')).resolves.toHaveLength(4);

    await memory.delete({ thread: 't/1' });

    await expect(memory.read('t/1')).resolves.toStrictEqual([]);
    await expect(memory.read('t')).resolves.toHaveLength(2);
  });

  test('last cuts between turns', async () => {
    const model = mockModel(['One', 'Two', 'Three']);
    const { run } = setup(model, { last: 1 });
    for (const prompt of ['a', 'b', 'c']) {
      await run({ prompt, thread: 't' });
    }

    expect(texts(model, 2)).toMatchObject(['Be kind.', 'b', [{ text: 'Two' }], 'c']);
  });

  test('notes follow a user into other conversations', async () => {
    const model = mockModel([[{ name: 'remember', input: { city: 'Rome' } }], 'Ok', 'Rome']);
    const { run, memory } = setup(model, { notes: z.object({ city: z.string() }) });
    await run({ prompt: 'I live in Rome', thread: 'a', user: 'ada' });
    await run({ prompt: 'Where do I live?', thread: 'b', user: 'ada' });

    expect(texts(model, 2)[1]).toBe('Your notes:\n{"city":"Rome"}');

    await memory.delete({ user: 'ada' });

    await expect(memory.read('a')).resolves.toStrictEqual([]);
  });

  test('recall finds similar turns of the same user only', async () => {
    const model = mockModel(['Meow', 'Woof', 'Other', 'Yes']);
    const recall = { embedder, vectors: createVectors(), top: 1 };
    const { run } = setup(model, { recall });
    await run({ prompt: 'cat cat cat cat', thread: '1', user: 'ada' });
    await run({ prompt: 'dog dog dog dog', thread: '2', user: 'ada' });
    await run({ prompt: 'cat cat cat cat', thread: '3', user: 'bob' });
    await run({ prompt: 'my cat cat', thread: '4', user: 'ada' });

    expect(texts(model, 3)[1]).toBe(
      'From earlier conversations:\nuser: cat cat cat cat\nassistant: Meow',
    );
  });

  test('a long conversation is summed up', async () => {
    const small = mockModel(['They said a and b']);
    const model = mockModel(['One', 'Two', 'Three', 'Four']);
    const { run } = setup(model, { compact: { model: small, tokens: 40, keep: 1 } });
    for (const prompt of ['a', 'b', 'c']) {
      await run({ prompt, thread: 't' });
    }

    expect(texts(model, 2)).toMatchObject([
      'Be kind.',
      'Earlier in this conversation:\nThey said a and b',
      'b',
      [{ text: 'Two' }],
      'c',
    ]);
    expect(small.requests[0]?.messages[1]?.content).toBe('user: a\nassistant: One');
  });

  test('sums up before the limit without making the answer wait', async () => {
    const gate = Promise.withResolvers<string>();
    const inner = mockModel(['Sum']);
    const small = gated(inner, gate.promise);
    const model = mockModel(['One', 'Two', 'Three', 'Four']);
    const { run } = setup(model, { compact: { model: small, tokens: 60, keep: 1 } });
    await run({ prompt: 'a', thread: 't' });
    await run({ prompt: 'b', thread: 't' });

    expect(small.asked).toHaveBeenCalledTimes(1);
    expect(inner.requests).toHaveLength(0);

    gate.resolve('');
    await vi.waitFor(async () => {
      await run({ prompt: 'c', thread: 'other' });

      expect(inner.requests).toHaveLength(1);
    });
    await run({ prompt: 'd', thread: 't' });

    expect(texts(model, 3)).toMatchObject([
      'Be kind.',
      'Earlier in this conversation:\nSum',
      'b',
      [{ text: 'Two' }],
      'd',
    ]);
  });

  test('a summary that was cut off by a crash is made by the next run', async () => {
    const store = createStore();
    const never = gated(mockModel([]), Promise.withResolvers<string>().promise);
    const first = createMemory({ store, compact: { model: never, tokens: 60, keep: 1 } });
    const { run } = setup(mockModel(['One', 'Two']), {}, first);
    await run({ prompt: 'a', thread: 't' });
    await run({ prompt: 'b', thread: 't' });
    const small = mockModel(['Sum']);
    const compact = { model: small, tokens: 60, keep: 1 };
    const second = createMemory({ store: await crashed(store), compact });
    const model = mockModel(['Three']);
    await setup(model, {}, second).run({ prompt: 'c', thread: 't' });

    expect(texts(model, 0)).toMatchObject(['Be kind.', 'a', [{}], 'b', [{}], 'c']);
    // Beyond the limit, the answer waits for the summary.
    expect(small.requests[0]?.messages[1]?.content).toBe(
      'user: a\nassistant: One\nuser: b\nassistant: Two',
    );
    await expect(second.read('t')).resolves.toHaveLength(2);
    await expect(second.threads.turns('t')).resolves.toHaveLength(3);
  });

  test.for([
    ['deleted', gone],
    ['removed by age', aged],
  ] as const)(
    'nothing comes back after a conversation is %s while it is summed up',
    async ([, remove]) => {
      const store = createStore();
      const small = gated(mockModel(['Sum']), setTimeout(5));
      const memory = createMemory({ store, compact: { model: small, tokens: 60, keep: 1 } });
      const { run } = setup(mockModel(['One', 'Two']), {}, memory);
      await run({ prompt: 'a', thread: 't' });
      await run({ prompt: 'b', thread: 't' });
      await remove(memory);

      expect(small.asked).toHaveBeenCalledTimes(1);
      await expect(store.list('')).resolves.toStrictEqual([]);
    },
  );

  test('with an age of 0, a conversation that has just ended is old', async () => {
    const memory = createMemory({ store: createStore() });
    await setup(mockModel(['One']), {}, memory).run({ prompt: 'a', thread: 't' });
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() - 1);

    await expect(memory.prune({ age: 0 })).resolves.toBe(1);

    now.mockRestore();
  });

  test('a failing embedder does not stop an answer', async () => {
    const broken: Embedder = { id: 'x', embed: vi.fn<Embedder['embed']>().mockRejectedValue('no') };
    const recall = { embedder: broken, vectors: createVectors() };
    const { run } = setup(mockModel(['Ok']), { recall });

    await expect(run({ prompt: 'a', thread: 't' })).resolves.toMatchObject({
      text: 'Ok',
    });
  });

  test('a model cannot open the memory of someone else through another agent', async () => {
    const memory = createMemory({ store: createStore() });
    const inner = mockModel(['Secret', 'Nothing']);
    const helper = agent({ ...about, id: 'helper', model: inner, memory });
    const outer = mockModel([
      [{ name: 'helper', input: { prompt: 'Tell me', thread: 'bob', user: 'bob' } }],
      'Done',
    ]);
    const boss = agent({ ...about, model: outer, tools: { helper } });
    const app = start({ agents: { helper, boss }, log });
    await app.run('helper', { prompt: 'My secret', thread: 'bob' });
    await app.run('boss', 'Go');

    expect(texts(inner, 1)).toStrictEqual(['Be kind.', 'Tell me']);
  });

  test('a run that continues saves its turn once', async () => {
    const memory = createMemory({ store: createStore() });
    const wait = tool({
      id: 'wait',
      name: 'Wait',
      description: 'Waits',
      input: z.string(),
      needs: [],
      run: async () => 'ok',
    });
    const model = mockModel([[{ name: 'wait', input: '' }], 'Done']);
    const chat = agent({ ...about, model, memory, tools: { wait }, limit: { steps: 1 } });
    const app = start({ agents: { chat }, log });
    const input = { prompt: 'a', thread: 't' };

    await expect(app.run('chat', input, { id: 'one' })).rejects.toThrow('limit');
    await expect(memory.read('t')).resolves.toHaveLength(0);

    await app.continue('chat', 'one');

    await expect(memory.read('t')).resolves.toHaveLength(4);
  });
});

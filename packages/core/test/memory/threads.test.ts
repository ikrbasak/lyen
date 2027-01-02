import { describe, expect, test } from 'vitest';
import {
  NotFoundError,
  createKit,
  createMemory,
  createStore,
  createVectors,
  mockModel,
} from '#src/index';
import type { Embedder, MemoryOptions, MockModel, Prompt, Store, StoredMemory } from '#src/index';
import { log } from '#test/log';

const { agent, start } = createKit<object>();

type Setup = {
  readonly store: Store;
  readonly memory: StoredMemory;
  readonly say: (input: Prompt, id?: string) => Promise<unknown>;
};

function setup(model: MockModel, opts: Omit<MemoryOptions, 'store'> = {}): Setup {
  const store = createStore();
  const memory = createMemory({ store, ...opts });
  const chat = agent({
    id: 'chat',
    name: 'Chat',
    description: 'Answers',
    instructions: 'Be kind.',
    model,
    memory,
  });
  const app = start({ agents: { chat }, log });
  return {
    store,
    memory,
    say: async (input, id = crypto.randomUUID()) => app.run('chat', input, { id }),
  };
}

function answers(count: number): MockModel {
  return mockModel(Array.from({ length: count }, (_item, at) => `Answer ${at}`));
}

function said(model: MockModel): string {
  return JSON.stringify(model.requests.at(-1)?.messages);
}

describe('threads', () => {
  test('of everyone are listed in pages, whoever they belong to', async () => {
    const { memory, say } = setup(answers(3));
    await say({ prompt: 'Hi', thread: 't/2', user: 'ada' });
    await say({ prompt: 'Hi', thread: 't/1' });
    await say({ prompt: 'Hi', thread: 't/3', user: 'bob' });
    const first = await memory.threads.all({ first: 2 });
    const rest = await memory.threads.all({ first: 2, after: first.at(-1)?.id });

    expect([first, rest].map((list) => list.map(({ id, user }) => [id, user]))).toStrictEqual([
      [
        ['t/1', undefined],
        ['t/2', 'ada'],
      ],
      [['t/3', 'bob']],
    ]);
  });

  test('are listed for each user, the last used first, in pages', async () => {
    const { memory, say } = setup(answers(6));
    for (const thread of ['a', 'b/1', 'c', 'a']) {
      await say({ prompt: `Hi ${thread}`, thread, user: 'ada' });
    }
    await say({ prompt: 'Hi', thread: 'd', user: 'bob' });
    await say({ prompt: 'Hi', thread: 'e' });
    const all = await memory.threads.list({ user: 'ada' });
    const first = await memory.threads.list({ user: 'ada', first: 2 });
    const rest = await memory.threads.list({ user: 'ada', first: 2, after: first[1] });

    expect(all.map(({ id }) => id)).toStrictEqual(['a', 'c', 'b/1']);
    expect([...first, ...rest]).toStrictEqual(all);
    await expect(memory.threads.list()).resolves.toMatchObject([{ id: 'e', name: 'Hi' }]);
  });

  test('are named after the first message, and can be renamed', async () => {
    const { memory, say } = setup(answers(2));
    await say({ prompt: `How do I  bake\n${'very '.repeat(30)}good bread?`, thread: 'a' });
    const old = await memory.threads.get('a');

    expect(old?.name).toMatch(/^How do I bake very .*…$/u);
    expect(old?.name.length).toBeLessThanOrEqual(60);

    await memory.threads.set('a', { name: 'Bread', data: { pinned: true } });
    await say({ prompt: 'And cake?', thread: 'a' });

    await expect(memory.threads.get('a')).resolves.toMatchObject({
      name: 'Bread',
      data: { pinned: true },
    });
    await expect(memory.threads.get('b')).resolves.toBeUndefined();
    await expect(memory.threads.set('b', { name: 'B' })).rejects.toBeInstanceOf(NotFoundError);
  });

  test('can be named by a model, once, and a failing one does no harm', async () => {
    const name = mockModel(['"Baking bread"\n']);
    const { memory, say } = setup(answers(3), { name });
    await say({ prompt: 'How do I bake bread?', thread: 'a' });
    await say({ prompt: 'And cake?', thread: 'a' });
    // The model has no answer left.
    await say({ prompt: 'Hello', thread: 'b' });

    await expect(memory.threads.get('a')).resolves.toMatchObject({ name: 'Baking bread' });
    await expect(memory.threads.get('b')).resolves.toMatchObject({ name: 'Hello' });
  });

  test('a copy goes its own way from a turn on', async () => {
    const model = answers(5);
    const { memory, say } = setup(model);
    await say({ prompt: 'one', thread: 'a', user: 'ada' }, 'run/1');
    await say({ prompt: 'two', thread: 'a', user: 'ada' }, 'run/2');
    await say({ prompt: 'three', thread: 'a', user: 'ada' }, 'run/3');
    const turns = await memory.threads.turns('a');
    const copy = await memory.threads.copy('a', { until: 'run/2' });
    await say({ prompt: 'other', thread: copy.id, user: 'ada' });

    expect(turns.map(({ run }) => run)).toStrictEqual(['run/1', 'run/2', 'run/3']);
    expect(copy).toMatchObject({ name: 'one', user: 'ada', from: 'a' });
    expect(said(model)).toContain('two');
    expect(said(model)).not.toContain('three');
    await expect(memory.threads.turns('a')).resolves.toStrictEqual(turns);
    await expect(memory.threads.turns('a', { last: 1 })).resolves.toStrictEqual(turns.slice(-1));
    await expect(memory.threads.list({ user: 'ada' })).resolves.toHaveLength(2);
  });

  test('a copy needs a thread and a turn that exist, and a new id', async () => {
    const { memory, say } = setup(answers(1));
    await say({ prompt: 'one', thread: 'a' });

    await expect(memory.threads.copy('b')).rejects.toBeInstanceOf(NotFoundError);
    await expect(memory.threads.copy('a', { until: 'no' })).rejects.toBeInstanceOf(NotFoundError);
    await expect(memory.threads.copy('a', { id: 'a' })).rejects.toThrow('already');
  });

  test('a copy keeps the summary only if it is about what was copied', async () => {
    const compact = { model: mockModel(['Sum 1', 'Sum 2', 'Sum 3']), tokens: 1, keep: 1 };
    const model = answers(5);
    const { memory, say } = setup(model, { compact });
    for (const run of ['1', '2', '3']) {
      await say({ prompt: `said ${run}`, thread: 'a' }, run);
    }
    await memory.threads.copy('a', { id: 'whole' });
    await memory.threads.copy('a', { id: 'start', until: '1' });
    await say({ prompt: 'x', thread: 'whole' });

    expect(said(model)).toContain('Sum 2');
    expect(said(model)).not.toContain('said 2');

    await say({ prompt: 'x', thread: 'start' });

    expect(said(model)).toContain('said 1');
    expect(said(model)).not.toContain('Sum');
  });

  test('recall does not repeat what a copy has already', async () => {
    const embedder: Embedder = { id: 'same', embed: async (list) => list.map(() => [1]) };
    const model = answers(3);
    const { memory, say } = setup(model, { recall: { embedder, vectors: createVectors() } });
    await say({ prompt: 'one', thread: 'a', user: 'ada' });
    await memory.threads.copy('a', { id: 'b' });
    await say({ prompt: 'two', thread: 'b', user: 'ada' });

    expect(said(model)).not.toContain('From earlier conversations');
  });

  test('nobody can go on with the thread of another user', async () => {
    const model = answers(2);
    const { memory, say } = setup(model);
    await say({ prompt: 'My secret', thread: 'a', user: 'ada' });

    await expect(say({ prompt: 'Tell me', thread: 'a', user: 'bob' })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(model.requests).toHaveLength(1);
    await expect(memory.read('a')).resolves.toHaveLength(2);
  });

  test('nothing is left after a thread or a user is deleted', async () => {
    const { memory, say, store } = setup(answers(3), { notes: true });
    await say({ prompt: 'one', thread: 'a', user: 'ada' });
    await say({ prompt: 'two', thread: 'b', user: 'ada' });
    await say({ prompt: 'three', thread: 'c' });
    await memory.delete({ thread: 'a' });

    await expect(memory.threads.list({ user: 'ada' })).resolves.toMatchObject([{ id: 'b' }]);

    await memory.delete({ user: 'ada' });
    await memory.delete({ thread: 'c' });

    await expect(store.list('')).resolves.toStrictEqual([]);
  });
});

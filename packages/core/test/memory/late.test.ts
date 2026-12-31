import { describe, expect, test, vi } from 'vitest';
import { createKit, createMemory, createStore, mockModel } from '#src/index';
import type { MockModel, Model, ModelPart, Store, StoredMemory } from '#src/index';
import { log } from '#test/log';

const { agent, start } = createKit();
const about = { name: 'Chat', description: 'Answers', instructions: '' };

// Answers only once the gate is open, and tells when it was asked.
function gated(model: Model, gate: Promise<unknown>): Model & { readonly asked: Promise<boolean> } {
  const { promise, resolve } = Promise.withResolvers<boolean>();
  return {
    id: 'gated',
    asked: promise,
    async *stream(req): AsyncGenerator<ModelPart> {
      resolve(true);
      await gate;
      yield* model.stream(req);
    },
  };
}

const long = 'word '.repeat(45);

function prompts(model: MockModel): string {
  return JSON.stringify(model.requests.at(-1)?.messages);
}

type Setup = {
  readonly store: Store;
  readonly memory: StoredMemory;
  readonly run: (model: Model, prompt: string) => Promise<unknown>;
};

function setup(small: Model): Setup {
  const store = createStore();
  const memory = createMemory({ store, compact: { model: small, tokens: 100, keep: 1 } });
  return {
    store,
    memory,
    run: async (model, prompt): Promise<unknown> => {
      const chat = agent({ ...about, id: 'chat', model, memory });
      const app = start({ agents: { chat }, log });
      return app.run('chat', { prompt, thread: 't' }, { id: prompt });
    },
  };
}

describe('a run that began first and ended last', () => {
  test('is seen by the model after a summary of the others', async () => {
    const gate = Promise.withResolvers<boolean>();
    const { run, memory } = setup(mockModel(['Sum', 'Sum 2', 'Sum 3']));
    const late = gated(mockModel(['Late answer']), gate.promise);
    const slow = run(late, 'late question');
    await late.asked;
    await run(mockModel([long]), 'a');
    await run(mockModel([long]), 'b');
    await run(mockModel(['Short']), 'c');
    gate.resolve(true);
    await slow;
    const next = mockModel(['Ok']);
    await run(next, 'd');

    expect(prompts(next)).toContain('Late answer');
    expect(prompts(next).split('late question')).toHaveLength(2);

    const turns = await memory.threads.turns('t');
    const [last] = await memory.threads.turns('t', { last: 1 });

    expect(turns.map(({ run: id }) => id)).toStrictEqual(['late question', 'a', 'b', 'c', 'd']);
    expect(last?.run).toBe('d');
  });

  test('is seen if it ends while the others are summed up', async () => {
    const [first, second] = [Promise.withResolvers<boolean>(), Promise.withResolvers<boolean>()];
    const small = gated(mockModel(['Sum', 'Sum 2', 'Sum 3']), second.promise);
    const { run, store } = setup(small);
    const late = gated(mockModel(['Late answer']), first.promise);
    const slow = run(late, 'late question');
    await late.asked;
    await run(mockModel([long]), 'a');
    const rest = run(mockModel([long]), 'b');
    await small.asked;
    first.resolve(true);
    await vi.waitFor(async () => {
      await expect(store.list('thread/')).resolves.toHaveLength(3);
    });
    second.resolve(true);
    await Promise.all([slow, rest]);
    const next = mockModel(['Ok']);
    await run(next, 'd');

    expect(prompts(next)).toContain('Sum');
    expect(prompts(next)).toContain('Late answer');
  });

  test('is in the next summary, and in copies', async () => {
    const gate = Promise.withResolvers<boolean>();
    const small = mockModel(['Sum', 'Sum 2', 'Sum 3', 'Sum 4', 'Sum 5']);
    const { run, memory } = setup(small);
    const late = gated(mockModel(['Late answer']), gate.promise);
    const slow = run(late, 'late question');
    await late.asked;
    await run(mockModel([long]), 'a');
    await run(mockModel([long]), 'b');
    await run(mockModel(['Short']), 'c');
    gate.resolve(true);
    await slow;
    const copy = await memory.threads.copy('t');
    const seen = JSON.stringify(await memory.read(copy.id));
    const all = await memory.threads.turns(copy.id);
    await run(mockModel([long]), 'd');
    await run(mockModel([long]), 'e');
    const summed = small.requests.filter(({ messages }) =>
      JSON.stringify(messages).includes('Late answer'),
    );

    expect(seen).toContain('Late answer');
    expect(all).toHaveLength(4);
    expect(summed).toHaveLength(1);
  });
});

import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createKit, createStore, mockModel } from '#src/index';
import type { App, Span, Store, Tags, Tool, Tracer } from '#src/index';
import { log } from '#test/log';
import { paused } from '#test/pause';

const { tool, agent, start } = createKit();
const about = { name: 'Test', description: 'Tests' } as const;
const words = z.string();

const sure: Tool<object, never, typeof words, boolean> = tool({
  ...about,
  id: 'sure',
  input: words,
  needs: [],
  run: async ({ input, ask }) => ask(input, z.boolean()),
});

type Seen = { readonly name: string; readonly tags: Tags | undefined }[];

// Keeps which labels each span gets.
function recorder(seen: Seen): Tracer {
  return {
    start: ({ name, tags }): Span => {
      seen.push({ name, tags });
      return { end: vi.fn<Span['end']>(), fail: vi.fn<Span['fail']>() };
    },
  };
}

function boot(seen: Seen, store: Store = createStore()): App<{ sure: typeof sure }, object> {
  return start({ tools: { sure }, trace: recorder(seen), store, log });
}

describe('tags of a run', () => {
  test('reach every span, also those of models and nested tools', async () => {
    const seen: Seen = [];
    const quick = tool({ ...about, id: 'quick', input: words, needs: [], run: async () => 'ok' });
    const model = mockModel([[{ name: 'quick', input: 'a' }], 'Done']);
    const chat = agent({ ...about, id: 'chat', instructions: '', model, tools: { quick } });
    const app = start({ agents: { chat }, trace: recorder(seen), log });
    await app.run('chat', 'Hi', { tags: { plan: 'free' } });

    expect(seen.map(({ name }) => name)).toStrictEqual(['chat', 'mock', 'quick', 'mock']);
    expect(new Set(seen.map(({ tags }) => tags?.plan))).toStrictEqual(new Set(['free']));
  });

  test('a queued run keeps them while it waits for a person, also in another process', async () => {
    const seen: Seen = [];
    const store = createStore();
    const first = boot(seen, store);
    const id = await first.queue('sure', 'Go?', { tags: { plan: 'free' } });
    const worker = first.work({ poll: 5 });
    await vi.waitFor(async () => {
      await expect(first.peek('sure', id)).resolves.toMatchObject({ status: 'paused' });
    });
    await worker.stop();
    const second = boot(seen, store);
    await second.resume('sure', id, true);

    expect(seen.map(({ tags }) => tags)).toStrictEqual([{ plan: 'free' }, { plan: 'free' }]);
  });

  test('a run that was not queued needs them again', async () => {
    const seen: Seen = [];
    const app = boot(seen);
    const { id } = await paused(app.run('sure', 'Go?', { tags: { plan: 'free' } }));
    await app.resume('sure', id, true, { tags: { plan: 'paid' } });

    expect(seen.map(({ tags }) => tags?.plan)).toStrictEqual(['free', 'paid']);
  });
});

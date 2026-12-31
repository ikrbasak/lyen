import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createKit, createStore } from '#src/index';
import type { Store } from '#src/index';
import { log } from '#test/log';
import { paused } from '#test/pause';

type Deps = { echo: (text: string) => Promise<string> };

const { tool, graph, workflow, start } = createKit<Deps>();
const input = z.string();
const say = tool({
  id: 'say',
  name: 'say',
  description: 'say',
  input,
  needs: ['echo'],
  run: async (ctx) => ctx.deps.echo(ctx.input),
});
const quiet = tool({
  id: 'quiet',
  name: 'quiet',
  description: 'quiet',
  input,
  needs: [],
  run: async ({ emit }) => {
    emit('quiet');
  },
});
const sure = tool({
  id: 'sure',
  name: 'sure',
  description: 'sure',
  input,
  needs: [],
  run: async ({ ask }) => ask('?', input),
});

// Keeps values the way a database does: as JSON.
function jsonstore(): Store {
  const inner = createStore();
  const store: Store = {
    ...inner,
    get: async (key) => {
      const text = z
        .string()
        .optional()
        .parse(await inner.get(key));
      const value: unknown = text === undefined ? undefined : JSON.parse(text);
      return value;
    },
    set: async (key, value) => inner.set(key, JSON.stringify(value)),
    list: async (prefix, opts) => {
      const list = await inner.list(prefix, opts);
      return Promise.all(list.map(async ({ key }) => ({ key, value: await store.get(key) })));
    },
  };
  return store;
}

describe('graph', () => {
  test('a node runs as soon as the ones it waits for are done', async () => {
    const slow = Promise.withResolvers<string>();
    const echo = vi.fn<Deps['echo']>(async (text) => text);
    echo.mockReturnValueOnce(slow.promise);
    const flow = graph({ id: 'graph', name: 'graph', description: 'graph', input })
      .node('slow', say, { with: () => 'slow' })
      .node('fast', say, { with: ({ input: text }) => text })
      .node('next', say, {
        after: ['fast'],
        with: ({ results }) => {
          // The slow node only ends once this one has begun.
          slow.resolve('slow');
          return `${results.fast}+`;
        },
      })
      .node('both', say, {
        after: ['slow', 'next'],
        with: ({ results }) => `${results.slow} ${results.next}`,
      });
    const app = start({ workflows: { flow }, deps: { echo }, log });

    await expect(app.run('flow', 'fast')).resolves.toStrictEqual({
      slow: 'slow',
      fast: 'fast',
      next: 'fast+',
      both: 'slow fast+',
    });
    expect(echo.mock.calls).toStrictEqual([['slow'], ['fast'], ['fast+'], ['slow fast+']]);
  });

  test('a skipped node has no result, and later nodes still run', async () => {
    const echo = vi.fn<Deps['echo']>(async (text) => text);
    const flow = graph({ id: 'graph', name: 'graph', description: 'graph', input })
      .node('no', say, { when: ({ input: text }) => text === 'x', with: () => 'no' })
      .node('yes', say, { after: ['no'], with: ({ results }) => `after ${results.no}` })
      .end(({ results }) => results.yes);

    await expect(
      start({ workflows: { flow }, deps: { echo }, log }).run('flow', 'a'),
    ).resolves.toBe('after undefined');
    expect(echo).toHaveBeenCalledTimes(1);
  });

  test('each fans out and keeps the order', async () => {
    const flow = graph({ id: 'graph', name: 'graph', description: 'graph', input })
      .each('all', say, { with: ({ input: text }) => text.split(''), limit: 2 })
      .end(({ results }) => results.all.join('-'));
    const app = start({ workflows: { flow }, deps: { echo: async (text) => text }, log });

    await expect(app.run('flow', 'abc')).resolves.toBe('a-b-c');
  });

  test('a pause keeps finished nodes, even if they returned nothing', async () => {
    const echo = vi.fn<Deps['echo']>(async (text) => text);
    const flow = graph({ id: 'graph', name: 'graph', description: 'graph', input })
      .node('nothing', quiet, { with: () => '' })
      .node('said', say, { after: ['nothing'], with: () => 'once' })
      .node('sure', sure, { with: () => '' })
      .node('end', say, { after: ['sure', 'said'], with: ({ results }) => results.sure });
    const nested = workflow({ id: 'nested', name: 'nested', description: 'nested', input }).step(
      flow,
    );
    const store = jsonstore();
    const { id } = await paused(
      start({ workflows: { nested }, store, deps: { echo }, log }).run('nested', ''),
    );
    const app = start({ workflows: { nested }, store, deps: { echo }, log });

    await expect(app.resume('nested', id, 'ok')).resolves.toMatchObject({ end: 'ok' });
    expect(echo.mock.calls).toStrictEqual([['once'], ['ok']]);
  });

  test('a failure stops what has not begun', async () => {
    const echo = vi.fn<Deps['echo']>().mockRejectedValue(new Error('down'));
    const flow = graph({ id: 'graph', name: 'graph', description: 'graph', input })
      .node('bad', say, { with: () => 'bad' })
      .node('after', say, { after: ['bad'], with: () => 'after' });

    await expect(
      start({ workflows: { flow }, deps: { echo }, log }).run('flow', ''),
    ).rejects.toThrow('down');
    expect(echo).toHaveBeenCalledTimes(1);
  });

  test('draws itself', () => {
    const flow = graph({ id: 'graph', name: 'graph', description: 'graph', input })
      .node('one', say, { with: () => '' })
      .each('two', say, { with: () => [] })
      .node('end', say, { after: ['one', 'two'], when: () => true, with: () => '' });

    expect(flow.graph).toStrictEqual({
      nodes: [
        { id: 'start', kind: 'start', label: 'start' },
        { id: 's_one', kind: 'step', label: 'one' },
        { id: 's_two', kind: 'each', label: 'each: two' },
        { id: 's_end', kind: 'step', label: 'end' },
        { id: 'end', kind: 'end', label: 'end' },
      ],
      edges: [
        { from: 'start', to: 's_one' },
        { from: 'start', to: 's_two' },
        { from: 's_one', to: 's_end', label: 'if' },
        { from: 's_two', to: 's_end', label: 'if' },
        { from: 's_end', to: 'end' },
      ],
    });
  });
});

import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createKit, createStore, mermaid } from '#src/index';
import type { Store } from '#src/index';
import { paused } from '#test/pause';

type Deps = { log: (text: string) => Promise<string> };

const { tool, graph, workflow, start } = createKit<Deps>();
const input = z.string();
const say = tool({
  id: 'say',
  input,
  needs: ['log'],
  run: async (ctx) => ctx.deps.log(ctx.input),
});
const quiet = tool({
  id: 'quiet',
  input,
  needs: [],
  run: async ({ emit }) => {
    emit('quiet');
  },
});
const sure = tool({ id: 'sure', input, needs: [], run: async ({ ask }) => ask('?', input) });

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
  };
  return store;
}

describe('graph', () => {
  test('a node runs as soon as the ones it waits for are done', async () => {
    const slow = Promise.withResolvers<string>();
    const log = vi.fn<Deps['log']>(async (text) => text);
    log.mockReturnValueOnce(slow.promise);
    const flow = graph({ id: 'graph', input })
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
    const app = start({ tools: { flow }, deps: { log } });

    await expect(app.run('flow', 'fast')).resolves.toStrictEqual({
      slow: 'slow',
      fast: 'fast',
      next: 'fast+',
      both: 'slow fast+',
    });
    expect(log.mock.calls).toStrictEqual([['slow'], ['fast'], ['fast+'], ['slow fast+']]);
  });

  test('a skipped node has no result, and later nodes still run', async () => {
    const log = vi.fn<Deps['log']>(async (text) => text);
    const flow = graph({ id: 'graph', input })
      .node('no', say, { when: ({ input: text }) => text === 'x', with: () => 'no' })
      .node('yes', say, { after: ['no'], with: ({ results }) => `after ${results.no}` })
      .end(({ results }) => results.yes);

    await expect(start({ tools: { flow }, deps: { log } }).run('flow', 'a')).resolves.toBe(
      'after undefined',
    );
    expect(log).toHaveBeenCalledTimes(1);
  });

  test('each fans out and keeps the order', async () => {
    const flow = graph({ id: 'graph', input })
      .each('all', say, { with: ({ input: text }) => text.split(''), limit: 2 })
      .end(({ results }) => results.all.join('-'));
    const app = start({ tools: { flow }, deps: { log: async (text) => text } });

    await expect(app.run('flow', 'abc')).resolves.toBe('a-b-c');
  });

  test('a pause keeps finished nodes, even if they returned nothing', async () => {
    const log = vi.fn<Deps['log']>(async (text) => text);
    const flow = graph({ id: 'graph', input })
      .node('nothing', quiet, { with: () => '' })
      .node('said', say, { after: ['nothing'], with: () => 'once' })
      .node('sure', sure, { with: () => '' })
      .node('end', say, { after: ['sure', 'said'], with: ({ results }) => results.sure });
    const nested = workflow({ id: 'nested', input }).step(flow);
    const store = jsonstore();
    const { id } = await paused(
      start({ tools: { nested }, store, deps: { log } }).run('nested', ''),
    );
    const app = start({ tools: { nested }, store, deps: { log } });

    await expect(app.resume('nested', id, 'ok')).resolves.toMatchObject({ end: 'ok' });
    expect(log.mock.calls).toStrictEqual([['once'], ['ok']]);
  });

  test('a failure stops what has not begun', async () => {
    const log = vi.fn<Deps['log']>().mockRejectedValue(new Error('down'));
    const flow = graph({ id: 'graph', input })
      .node('bad', say, { with: () => 'bad' })
      .node('after', say, { after: ['bad'], with: () => 'after' });

    await expect(start({ tools: { flow }, deps: { log } }).run('flow', '')).rejects.toThrow('down');
    expect(log).toHaveBeenCalledTimes(1);
  });

  test('draws itself', () => {
    const flow = graph({ id: 'graph', input })
      .node('one', say, { with: () => '' })
      .each('two', say, { with: () => [] })
      .node('end', say, { after: ['one', 'two'], when: () => true, with: () => '' });

    expect(mermaid(flow.graph)).toBe(
      [
        'flowchart TD',
        '  n_start["start"]',
        '  n_s_one["one"]',
        '  n_s_two["each: two"]',
        '  n_s_end["end"]',
        '  n_end["end"]',
        '  n_start --> n_s_one',
        '  n_start --> n_s_two',
        '  n_s_one -->|"if"| n_s_end',
        '  n_s_two -->|"if"| n_s_end',
        '  n_s_end --> n_end',
      ].join('\n'),
    );
  });
});

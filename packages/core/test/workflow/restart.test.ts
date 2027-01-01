import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createKit, createStore } from '#src/index';
import { log } from '#test/log';

type Deps = { hook: (text: string) => Promise<string> };

const { tool, workflow, graph, start } = createKit<Deps>();
const input = z.string();
const about = { name: 'Test', description: 'Tests', input } as const;

const add = tool({
  ...about,
  id: 'add',
  needs: ['hook'],
  run: async ({ input: text, deps }) => deps.hook(text),
});
const last = tool({ ...add, id: 'last' });

async function plus(text: string): Promise<string> {
  return `${text}+`;
}

async function down(): Promise<never> {
  throw new Error('down');
}

const flow = workflow({ ...about, id: 'flow' })
  .step(add)
  .map(({ data }) => `${data}m`)
  .step(add)
  .step(last);

describe('restart', () => {
  test('a workflow knows the names of its steps', () => {
    expect(flow.steps).toStrictEqual(['add', 'map', 'add 2', 'last']);
  });

  test('goes back to a step with the data it had', async () => {
    const hook = vi.fn<Deps['hook']>(plus);
    hook.mockImplementationOnce(plus).mockImplementationOnce(plus).mockImplementationOnce(down);
    const app = start({ workflows: { flow }, deps: { hook }, log });

    await expect(app.run('flow', 'a', { id: 'one' })).rejects.toThrow('down');

    hook.mockClear();

    await expect(app.restart('flow', 'one', { from: 'add 2' })).resolves.toBe('a+m++');
    expect(hook.mock.calls).toStrictEqual([['a+m'], ['a+m+']]);
    await expect(app.runs()).resolves.toStrictEqual([]);
  });

  test('goes back to the first step, and forgets what came after when it fails again', async () => {
    const hook = vi.fn<Deps['hook']>(plus);
    hook.mockImplementationOnce(plus).mockImplementationOnce(plus).mockImplementationOnce(down);
    const app = start({ workflows: { flow }, deps: { hook }, log });

    await expect(app.run('flow', 'a', { id: 'one' })).rejects.toThrow('down');

    hook.mockImplementationOnce(down);

    await expect(app.restart('flow', 'one', { from: 'add' })).rejects.toThrow('down');
    await expect(app.restart('flow', 'one', { from: 'last' })).rejects.toThrow('has not reached');

    hook.mockClear();

    await expect(app.continue('flow', 'one')).resolves.toBe('a+m++');
    expect(hook).toHaveBeenCalledTimes(3);
  });

  test('an unknown step is an error that names the others', async () => {
    const hook = vi.fn<Deps['hook']>(down).mockImplementationOnce(plus);
    const app = start({ workflows: { flow }, deps: { hook }, log });

    await expect(app.run('flow', 'a', { id: 'one' })).rejects.toThrow('down');
    await expect(app.restart('flow', 'one', { from: 'other' })).rejects.toThrow('add, map, add 2');
  });

  test('works in a queued workflow that was approved and waits for a person', async () => {
    const store = createStore();
    const hook = vi.fn<Deps['hook']>(plus);
    const asks = workflow({ ...about, id: 'asks', approve: true })
      .step(add)
      .ask(({ data }) => data, z.string())
      .map(({ data }) => data);
    const app = start({ workflows: { asks }, deps: { hook }, store, log });
    const worker = app.work({ poll: 5 });
    const id = await app.queue('asks', 'a');

    await expect(app.result('asks', id)).rejects.toMatchObject({ question: { type: 'approval' } });

    await app.answer(id, true);

    await expect(app.result('asks', id)).rejects.toMatchObject({ question: 'a+' });

    hook.mockResolvedValueOnce('b');

    await expect(app.restart('asks', id, { from: 'add' })).rejects.toMatchObject({ question: 'b' });

    await app.answer(id, 'yes');

    await expect(app.result('asks', id)).resolves.toStrictEqual({ data: 'b', answer: 'yes' });

    await worker.stop();
  });

  test('goes back to a later step of a workflow that was approved', async () => {
    const hook = vi.fn<Deps['hook']>(plus);
    const asks = workflow({ ...about, id: 'asks', approve: true })
      .step(add)
      .step(last);
    const app = start({ workflows: { asks }, deps: { hook }, store: createStore(), log });
    hook.mockImplementationOnce(plus).mockImplementationOnce(down);

    await expect(app.run('asks', 'a', { id: 'one' })).rejects.toThrow('waiting');
    await expect(app.resume('asks', 'one', true)).rejects.toThrow('down');
    await expect(app.restart('asks', 'one', { from: 'last' })).resolves.toBe('a++');
    expect(hook.mock.calls).toStrictEqual([['a'], ['a+'], ['a+']]);
  });

  test('a graph repeats a node and all that depend on it', async () => {
    const hook = vi.fn<Deps['hook']>(plus);
    const net = graph({ ...about, id: 'net' })
      .node('one', add, { with: () => 'one' })
      .node('two', add, { with: () => 'two' })
      .node('sum', add, {
        after: ['one', 'two'],
        with: ({ results }) => results.one + results.two,
      })
      .node('end', last, { after: ['sum'], with: ({ results }) => results.sum })
      .end(({ results }) => results.end);
    hook
      .mockImplementationOnce(plus)
      .mockImplementationOnce(plus)
      .mockImplementationOnce(plus)
      .mockImplementationOnce(down);
    const app = start({ workflows: { net }, deps: { hook }, log });

    await expect(app.run('net', '', { id: 'one' })).rejects.toThrow('down');

    hook.mockReset();
    hook.mockImplementation(async (text) => text.toUpperCase());

    await expect(app.restart('net', 'one', { from: 'two' })).resolves.toBe('ONE+TWO');
    expect(hook.mock.calls).toStrictEqual([['two'], ['one+TWO'], ['ONE+TWO']]);
  });
});

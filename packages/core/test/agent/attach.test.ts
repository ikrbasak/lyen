import { describe, expect, test, vi } from 'vitest';
import {
  attach,
  cached,
  createCache,
  createMemory,
  createStore,
  isattached,
  mockModel,
} from '#src/index';
import type { Hooks, MockModel } from '#src/index';
import { crashed } from '#test/crash';
import { log } from '#test/log';
import { about, kit, load, results, sent } from '#test/long';
import { paused } from '#test/pause';
import { photo, png, shoot } from '#test/photo';
import type { Shot } from '#test/photo';

const { tool, agent, guard, start } = kit;

const tools = { load, photo };
const cat = { type: 'result', name: 'photo', data: 'Photo of cat', files: [png('cat')] };
const rule = {
  id: 'rule',
  name: 'Rule',
  description: 'Checks',
  on: ['result'],
  needs: [],
} as const;

async function hooked(
  after: NonNullable<Hooks<Record<never, never>>['after']>,
): Promise<MockModel> {
  const model = mockModel([shoot(), 'Done']);
  const chat = agent({ ...about, model, tools, hooks: { after } });
  await start({ agents: { chat }, log }).run('chat', 'Go');
  return model;
}

describe('files in results', () => {
  test('the model gets them next to the text, and the app the whole result', async () => {
    const model = mockModel([shoot(), 'Done']);
    const app = start({ agents: { chat: agent({ ...about, model, tools }) }, tools, log });
    const stream = app.stream('chat', 'Go');
    const events = await Array.fromAsync(stream);
    const { messages } = await stream.result;

    expect(results(sent(model, 1))).toStrictEqual([{ ...cat, id: '1-0', failed: false }]);
    expect(results(messages)).toStrictEqual(results(sent(model, 1)));
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'end', data: { text: 'Photo of cat', image: 'cat' } }),
    );
    await expect(app.run('photo', 'dog')).resolves.toStrictEqual({
      text: 'Photo of dog',
      image: 'dog',
    });
  });

  test('without files, and for data that only looks like it, nothing changes', async () => {
    const odd = { data: 'x', files: [png('x')] };
    const same = tool({
      id: 'same',
      name: 'Same',
      description: 'Returns data',
      input: load.input,
      needs: [],
      run: async () => odd,
    });
    const none = tool({ ...photo, id: 'none', name: 'None', show: () => attach(undefined, []) });
    const model = mockModel([[...shoot('a', 'same'), ...shoot('b', 'none')], 'Done']);
    const chat = agent({ ...about, model, tools: { same, none } });
    await start({ agents: { chat }, log }).run('chat', 'Go');

    expect(results(sent(model, 1))).toStrictEqual([
      { type: 'result', id: '1-0', name: 'same', data: odd, failed: false },
      { type: 'result', id: '1-1', name: 'none', data: 'Done', failed: false },
    ]);
    expect([odd, attach('x', [])].map((value) => isattached(value))).toStrictEqual([false, true]);
  });

  test('a guard checks the text, and one that blocks takes the files away', async () => {
    const check = vi.fn<(text: string) => { text: string } | { block: string }>();
    check.mockReturnValueOnce({ text: 'Photo' }).mockReturnValueOnce({ block: 'No photos' });
    const own = guard({ ...rule, check: async ({ text }) => check(text) });
    const model = mockModel([shoot(), shoot(), 'Done']);
    const chat = agent({ ...about, model, tools, guards: [own] });
    await start({ agents: { chat }, log }).run('chat', 'Go');
    const [first, second] = results(sent(model, 2));

    expect(check.mock.calls).toStrictEqual([['Photo of cat'], ['Photo of cat']]);
    expect(first).toMatchObject({ data: 'Photo', files: [png('cat')] });
    expect(second).toMatchObject({ failed: true });
    expect(second).not.toHaveProperty('files');
  });

  test('a hook sees the files, and what it returns replaces the whole result', async () => {
    const watch = vi.fn<() => undefined>();
    const seen = await hooked(watch);
    const plain = await hooked(() => ({ data: 'Hidden' }));
    const other = await hooked(({ result }) => ({ ...result, files: [png('blurred')] }));

    expect(watch).toHaveBeenCalledWith(
      expect.objectContaining({
        result: { data: 'Photo of cat', files: [png('cat')], failed: false },
      }),
    );
    expect(results(sent(seen, 1))).toMatchObject([cat]);
    expect(results(sent(plain, 1))).toStrictEqual([
      { type: 'result', id: '1-0', name: 'photo', data: 'Hidden', failed: false },
    ]);
    expect(results(sent(other, 1))).toMatchObject([{ ...cat, files: [png('blurred')] }]);
  });

  test('survive a pause and a crash', async () => {
    const store = createStore();
    const early = mockModel([shoot(), shoot('dog', 'careful')]);
    const late = mockModel(['Done']);
    const careful = tool({ ...photo, id: 'careful', name: 'Careful', approve: true });
    const both = { ...about, tools: { photo, careful } };
    const first = start({ agents: { chat: agent({ ...both, model: early }) }, store, log });
    const { id } = await paused(first.run('chat', 'Go'));
    const copy = await crashed(store);
    const chat = agent({ ...both, model: late });
    await start({ agents: { chat }, store: copy, log }).resume('chat', id, true);

    expect(results(sent(late, 0))).toMatchObject([cat, { files: [png('dog')] }]);
  });

  test('stay in a conversation, and in results that a tool or a model keeps', async () => {
    const memory = createMemory({ store: createStore() });
    const cache = createCache();
    const run = vi.fn<() => Promise<Shot>>(async () => ({ text: 'Photo of cat', image: 'cat' }));
    const kept = tool({ ...photo, run, cache: { ttl: 60_000, key: ({ input }) => input } });
    const inner = mockModel([shoot(), 'One', shoot(), 'Two']);
    const model = cached(inner, { cache, ttl: 60_000 });
    const chat = agent({ ...about, model, tools: { photo: kept }, memory });
    const app = start({ agents: { chat }, cache, log });
    await app.run('chat', { prompt: 'Go', thread: 'a' });
    const { text } = await app.run('chat', { prompt: 'Go', thread: 'b' });
    await app.run('chat', { prompt: 'More', thread: 'a' });

    expect(text).toBe('One');
    expect(inner.requests).toHaveLength(4);
    expect(run).toHaveBeenCalledTimes(1);
    expect(results(sent(inner, 3))).toMatchObject([cat, cat]);
  });

  test('a judge learns that there are files, but does not get them', async () => {
    const judge = mockModel(['{"reached": true, "missing": ""}']);
    const model = mockModel([shoot(), 'Done']);
    const chat = agent({ ...about, model, tools, goal: { text: 'A photo', judge } });
    await start({ agents: { chat }, log }).run('chat', 'Go');
    const text = JSON.stringify(sent(judge, 0));

    expect(text).toContain('image/png');
    expect(text).not.toContain(String.raw`"data\\\":\\\"cat-in-base64`);
  });
});

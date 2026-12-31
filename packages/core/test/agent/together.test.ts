import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import {
  ContextError,
  cached,
  createCache,
  createMemory,
  createStore,
  length,
  mockModel,
} from '#src/index';
import type { Model, ModelPart, Turn } from '#src/index';
import { finish, found, late, scripted, search, words } from '#test/hosted';
import { log } from '#test/log';
import { about, kit, later, load, notes, slow, steps, story } from '#test/long';

const { agent, start, tool } = kit;
const tools = { load: slow };

// A call with a long input, which stays as it is.
const long: Turn = [{ name: 'load', input: `bad${'y'.repeat(2500)}` }];
const full: Pick<Model, 'stream'> = {
  stream: () => {
    throw new ContextError('small');
  },
};

function fits(size: number, model: Model): Pick<Model, 'stream'> {
  return size > 12_000 ? full : model;
}

describe('summaries with other options', () => {
  test('a call in the background is not parted from its result', async () => {
    const gate = Promise.withResolvers<string>();
    const wait = tool({ ...later, id: 'wait', name: 'Wait', run: async () => gate.promise });
    const open = tool({
      ...load,
      id: 'open',
      name: 'Open',
      run: async () => {
        gate.resolve('late');
        return setTimeout(2, 'ok');
      },
    });
    const model = mockModel([
      [{ name: 'wait', input: '' }],
      ...steps(8).slice(0, -1),
      [{ name: 'open', input: '' }],
      ...steps(3),
    ]);
    const small = mockModel(notes(3));
    const chat = agent({
      ...about,
      model,
      tools: { ...tools, wait, open },
      compact: { tokens: 8000, model: small },
    });
    const res = await start({ agents: { chat }, log }).run('chat', 'Go');
    const asked = JSON.stringify(small.requests[0]?.messages);

    expect(res.text).toBe('Done');
    expect(asked).toContain('Started in the background');
    expect(asked).toContain('Results of background calls');
  });

  test('a call of the provider is not parted from its late result', async () => {
    const pages = Array.from({ length: 17 }, (_item, at): readonly ModelPart[] => [
      { type: 'call', id: `c${at}`, name: 'load', input: `p${at}` },
      finish('calls'),
    ]);
    const [first = []] = pages;
    const [last = []] = pages.slice(8);
    const { model } = scripted(
      [search, ...first],
      ...pages.slice(1, 8),
      [found, ...last],
      ...pages.slice(9),
      [words('Done'), finish()],
    );
    const small = mockModel(notes(3));
    const chat = agent({
      ...about,
      model,
      tools,
      hosted: { web: late },
      compact: { tokens: 10_800, model: small },
    });
    const res = await start({ agents: { chat }, log }).run('chat', 'Go');
    const asked = JSON.stringify(small.requests[0]?.messages);

    expect(res.text).toBe('Done');
    expect(asked.match(/s1/gu)).toHaveLength(2);
  });

  test('works together with the other options of an agent', async () => {
    const model = mockModel(steps(12));
    const cache = createCache();
    const before = vi.fn<() => undefined>();
    const chat = agent({
      ...about,
      model: cached(model, { cache, ttl: 60_000 }),
      search: { always: ['load'] },
      tools: { load: slow, other: later },
      extra: () => ({ tools: { more: { ...later, id: 'more' } } }),
      hooks: { before },
      guards: [length(5000, ['output', 'result'])],
      goal: { text: 'Read', judge: mockModel(['{"reached": true, "missing": ""}']) },
      memory: createMemory({ store: createStore() }),
      compact: { tokens: 8000, model: mockModel(notes(9)) },
    });
    const app = start({ agents: { chat }, log });
    const res = await app.run('chat', { prompt: 'Go', thread: 't' });

    expect(res).toMatchObject({ text: 'Done', goal: { reached: true } });
    expect(story(model).at(-1)).toBe('Note 2. p8 p9 p10 p11');
    expect(before).toHaveBeenCalledTimes(12);
  });

  test('sums up at once when a model is full and no result can be shortened', async () => {
    const inner = mockModel([...Array.from({ length: 6 }, (): Turn => long), 'Done']);
    const asked: number[] = [];
    const model: Model = {
      id: 'small',
      async *stream(req): AsyncGenerator<ModelPart> {
        const size = JSON.stringify(req.messages).length;
        asked.push(size);
        yield* fits(size, inner).stream(req);
      },
    };
    const small = mockModel(notes(3));
    const chat = agent({ ...about, model, tools, compact: { tokens: 50_000, model: small } });
    const res = await start({ agents: { chat }, log }).run('chat', 'Go');

    expect(res).toMatchObject({ text: 'Done', steps: 7 });
    expect(small.requests.length).toBeGreaterThan(0);
    // The last one may begin with the last step, and then it is stopped.
    expect(res.usage.input).toBeGreaterThanOrEqual(60 + small.requests.length * 10);
    expect(Math.max(...asked)).toBeLessThan(18_000);
  });
});

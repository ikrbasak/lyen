import { describe, expect, test, vi } from 'vitest';
import { ContextError, createStore, mockModel, pii } from '#src/index';
import type { Model, ModelPart, ModelRequest, Turn } from '#src/index';
import { crashed } from '#test/crash';
import { log } from '#test/log';
import { about, kit, load, seen, steps } from '#test/long';

const { agent, start, tool } = kit;
const tools = { load };

type Small = Model & { readonly asked: string[]; readonly taken: ModelRequest[] };

function full(is: boolean): void {
  if (is) {
    throw new ContextError('no');
  }
}

// A model whose context has room for some letters.
function small(room: number, turns: readonly Turn[], id = 'small'): Small {
  const inner = mockModel(turns);
  const asked: string[] = [];
  const taken: ModelRequest[] = [];
  return {
    id,
    asked,
    taken,
    async *stream(req): AsyncGenerator<ModelPart> {
      asked.push(seen(req));
      if (JSON.stringify(req.messages).length > room) {
        throw new ContextError(id);
      }
      taken.push(req);
      yield* inner.stream(req);
    },
  };
}

// Loads some pages, and then has no room in the middle of its first answer.
function late(first: string): Model {
  const inner = mockModel([...steps(5).slice(0, -1), 'Ask ada@x.io today.\n']);
  let tries = 0;
  return {
    id: 'late',
    async *stream(req): AsyncGenerator<ModelPart> {
      tries += 1;
      if (tries === 6) {
        yield { type: 'text', text: first };
        throw new ContextError('late');
      }
      yield* inner.stream(req);
    },
  };
}

describe('a full context', () => {
  test('results are shortened, the step is repeated, and later steps stay small', async () => {
    const model = small(20_500, steps(8));
    const chat = agent({ ...about, model, tools, compact: true });
    const res = await start({ agents: { chat }, log }).run('chat', 'Go');

    expect(res).toMatchObject({ text: 'Done', steps: 9 });
    expect(model.asked).toStrictEqual([
      '',
      'p0',
      'p0 p1',
      'p0 p1 p2',
      'p0 p1 p2 p3',
      'p0 p1 p2 p3 p4',
      '- - - p3 p4',
      '- - - p3 p4 p5',
      '- - - - - - p6',
      '- - - - - - p6 p7',
    ]);
    expect(JSON.stringify(res.messages)).not.toContain('Shortened');
  });

  test('it stays as it was after a crash', async () => {
    const store = createStore();
    const first = agent({
      ...about,
      model: small(20_500, steps(8).slice(0, 6)),
      tools,
      compact: true,
    });
    const failed = start({ agents: { chat: first }, store, log }).run('chat', 'Go', { id: 'one' });

    await expect(failed).rejects.toThrow('no turn 7');

    const model = small(20_500, steps(8).slice(6));
    const second = agent({ ...about, model, tools, compact: true });
    const app = start({ agents: { chat: second }, store: await crashed(store), log });
    await app.continue('chat', 'one');

    expect(model.asked).toStrictEqual(['- - - p3 p4 p5', '- - - - - - p6', '- - - - - - p6 p7']);
  });

  test('it fails with a clear error after a few tries, and is not retried', async () => {
    const model = small(4000, steps(1));
    const chat = agent({ ...about, model, tools, compact: true, retry: { max: 3 } });
    const error: unknown = await start({ agents: { chat }, log })
      .run('chat', 'Go')
      .catch((error_: unknown) => error_);

    expect(error).toBeInstanceOf(ContextError);
    expect(error).toMatchObject({
      model: 'small',
      message: 'The conversation is too long for the context of model "small"',
    });
    // The only result is the newest one, which must stay whole.
    expect(model.asked).toStrictEqual(['', 'p0']);
  });

  test('the number of tries is limited', async () => {
    const inner = small(Infinity, steps(12));
    const asked = vi.fn<() => void>();
    const model: Model = {
      id: 'no',
      async *stream(req): AsyncGenerator<ModelPart> {
        asked();
        full(inner.taken.length === 12);
        yield* inner.stream(req);
      },
    };
    const chat = agent({ ...about, model, tools, compact: true });

    await expect(start({ agents: { chat }, log }).run('chat', 'Go')).rejects.toThrow(ContextError);
    expect(asked.mock.calls.length).toBeGreaterThan(13);
    expect(asked.mock.calls.length).toBeLessThanOrEqual(16);
  });

  test('the same model is asked again before the next one', async () => {
    const model = small(20_500, steps(5));
    const next = mockModel(['Other']);
    const chat = agent({ ...about, model: [model, next], tools, compact: true });
    const plain = agent({
      ...about,
      id: 'plain',
      model: [small(20_500, steps(5)), next],
      tools,
    });
    const app = start({ agents: { chat, plain }, log });

    await expect(app.run('chat', 'Go')).resolves.toMatchObject({ text: 'Done' });
    expect(next.requests).toHaveLength(0);
    await expect(app.run('plain', 'Go')).resolves.toMatchObject({ text: 'Other' });
  });

  test('without compact, or with messages from a plan, the error is passed on', async () => {
    const one = small(100, []);
    const two = small(100, []);
    const long = 'x'.repeat(200);
    const plain = agent({ ...about, model: one, tools });
    const planned = agent({
      ...about,
      id: 'planned',
      model: two,
      tools,
      compact: true,
      plan: () => ({ messages: [{ role: 'user', content: long }] }),
    });
    const app = start({ agents: { plain, planned }, log });

    await expect(app.run('plain', long)).rejects.toThrow(ContextError);
    await expect(app.run('planned', long)).rejects.toThrow(ContextError);
    expect(one.asked.length + two.asked.length).toBe(2);
  });

  test('nothing is repeated once text was sent', async () => {
    const stream = vi.fn<() => void>();
    const model: Model = {
      id: 'late',
      async *stream() {
        stream();
        yield { type: 'text', text: 'Half' };
        throw new ContextError('late');
      },
    };
    const page = tool({ ...load, id: 'page', name: 'Page' });
    const chat = agent({ ...about, model, tools: { page }, compact: true });

    await expect(start({ agents: { chat }, log }).run('chat', 'Go')).rejects.toThrow(ContextError);
    expect(stream).toHaveBeenCalledTimes(1);
  });

  test.for([true, false])('text that a guard holds back is not sent, live: %s', async (live) => {
    const guards = [pii({ live })];
    const chat = agent({ ...about, model: late('ada@x'), tools, compact: true, guards });
    const stream = start({ agents: { chat }, log }).stream('chat', 'Go');
    const shown: string[] = [];
    for await (const text of stream.text()) {
      shown.push(text);
    }
    const { text, steps: count } = await stream.result;

    expect(shown.join('')).toBe(text);
    expect(text).toMatch(/^Ask (?!ada@x).+ today\.\n$/u);
    expect(count).toBe(6);
  });

  test('nothing is repeated once a guard has let a part through', async () => {
    const model = late('Ask Ada today.\nOr');
    const guards = [pii({ live: true })];
    const chat = agent({ ...about, model, tools, compact: true, guards });

    await expect(start({ agents: { chat }, log }).run('chat', 'Go')).rejects.toThrow(ContextError);
  });
});

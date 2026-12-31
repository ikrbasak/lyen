import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import { NotFoundError, createMemory, createStore, mockModel } from '#src/index';
import type { Busy, Entry, Message, Model, ModelPart, Store } from '#src/index';
import { crashed } from '#test/crash';
import { begin, boot, context, shared } from '#test/talk/talk';

const opts = { context };
const words = ['one', 'two', 'three'];

// Calls a tool for each new message, and then answers.
function talker(): Model {
  const usage = { input: 1, output: 1, cached: 0 };
  const now = { count: 0 };
  return {
    id: 'talker',
    async *stream({ messages }): AsyncGenerator<ModelPart> {
      now.count += 1;
      if (messages.at(-1)?.role === 'tool') {
        yield { type: 'text', text: 'Done' };
        yield { type: 'finish', reason: 'stop', usage };
        return;
      }
      yield { type: 'call', id: crypto.randomUUID(), name: 'work', input: String(now.count) };
      yield { type: 'finish', reason: 'calls', usage };
    },
  };
}

type Dying = Store & { readonly writes: () => number; readonly dead: Promise<boolean> };

// Fails for good after some writes, as if the process ended there.
function dying(store: Store, max: number): Dying {
  const { promise: dead, resolve } = Promise.withResolvers<boolean>();
  const now = { writes: 0 };
  function check(): void {
    if (now.writes >= max) {
      resolve(true);
      throw new Error('The process is gone');
    }
  }
  function count(): void {
    check();
    now.writes += 1;
  }
  return {
    dead,
    writes: () => now.writes,
    get: async (key): Promise<unknown> => {
      check();
      return store.get(key);
    },
    list: async (prefix, more): Promise<readonly Entry[]> => {
      check();
      return store.list(prefix, more);
    },
    set: async (key, value): Promise<void> => {
      count();
      await store.set(key, value);
    },
    add: async (key, value): Promise<boolean> => {
      count();
      return store.add(key, value);
    },
    delete: async (key): Promise<void> => {
      count();
      await store.delete(key);
    },
    clear: async (prefix): Promise<void> => {
      count();
      await store.clear(prefix);
    },
  };
}

async function speak(store: Store, busy: Busy): Promise<void> {
  const app = boot(talker(), { store });
  for (const word of words) {
    await app.say('chat', { prompt: word, thread: 't', user: 'ada' }, { ...opts, busy, id: word });
  }
}

async function finished(store: Store): Promise<void> {
  const app = boot(talker(), { store });
  await vi.waitFor(
    async () => {
      const left = [await app.runs(), await store.list('talk/t/in/'), await store.list('due/')];

      expect(left).toStrictEqual([[], [], []]);
    },
    { timeout: 5000, interval: 2 },
  );
}

// What people said, from all turns, in order.
async function heard(store: Store): Promise<readonly unknown[]> {
  const turns = await createMemory({ store }).threads.turns('t');
  return turns
    .flatMap(({ messages }) => messages)
    .filter(({ role }) => role === 'user')
    .map(({ content }) => content);
}

async function live(store: Store, busy: Busy): Promise<void> {
  // The worker is at work while the others arrive.
  const worker = boot(talker(), { store }).work({ poll: 5, lease: 3000 });
  await speak(store, busy);
  await finished(store);
  await worker.stop();
}

// Ends the process at one write, and lets another one go on from what is left.
async function survive(busy: Busy, max: number): Promise<readonly unknown[]> {
  const inner = createStore();
  const store = dying(inner, max);
  const worker = boot(talker(), { store }).work({ poll: 5 });
  const work = Promise.allSettled([speak(store, busy)]);
  await Promise.race([store.dead, setTimeout(200)]);
  const rest = await crashed(inner);
  await Promise.all([work, worker.stop({ wait: 0 })]);
  // Whoever got no reply says it again, with the same id.
  await live(rest, busy);
  return heard(rest);
}

function topic(messages: readonly Message[]): string {
  const first = messages.find(({ role }) => role === 'user');
  return JSON.stringify(first?.content).slice(1, 2);
}

function some(at: number): Busy {
  return at % 3 === 0 ? 'wait' : 'join';
}

describe('a conversation after a crash', () => {
  test.each(['join', 'wait', 'stop'] as const)(
    'loses, repeats and swaps no message at any point: %s',
    async (busy) => {
      const store = dying(createStore(), Infinity);
      await live(store, busy);
      const points = [...Array.from({ length: store.writes() }).keys()];
      const all: (readonly [number, readonly unknown[]])[] = [];
      for (const at of points) {
        all.push([at, await survive(busy, at)]);
      }

      expect(points.length).toBeGreaterThan(30);
      expect(all.filter(([, list]) => list.join(',') !== words.join(','))).toStrictEqual([]);
    },
    60_000,
  );

  test('has one run at a time, whoever speaks and works', async () => {
    const both = shared();
    const active = new Map([
      ['a', 0],
      ['b', 0],
      ['c', 0],
    ]);
    const most: number[] = [];
    const model: Model = {
      id: 'counter',
      async *stream({ messages }): AsyncGenerator<ModelPart> {
        const thread = topic(messages);
        const count = Number(active.get(thread)) + 1;
        active.set(thread, count);
        most.push(count);
        await setTimeout(3);
        active.set(thread, count - 1);
        yield { type: 'text', text: 'Ok' };
        yield { type: 'finish', reason: 'stop', usage: { input: 1, output: 1, cached: 0 } };
      },
    };
    const [left, right] = [boot(model, both), boot(model, both)] as const;
    begin(left);
    begin(right);
    const threads = ['a', 'b', 'c'];
    const numbers = [...Array.from({ length: 12 }).keys()];
    await Promise.all(
      threads.map(async (thread) => {
        for (const at of numbers) {
          const line = { prompt: `${thread} ${at}`, thread };
          const more = { ...opts, id: String(at), busy: some(at) };
          // A platform that delivers twice, to two processes.
          await Promise.all([left.say('chat', line, more), right.say('chat', line, more)]);
        }
      }),
    );
    await vi.waitFor(async () => {
      await expect(both.store.list('due/')).resolves.toStrictEqual([]);
      await expect(both.store.list('talk/a/in/')).resolves.toStrictEqual([]);
    });
    const { threads: kept } = createMemory({ store: both.store });
    const said = await Promise.all(
      threads.map(async (thread) => {
        const turns = await kept.turns(thread);
        return turns
          .flatMap(({ messages }) => messages)
          .filter(({ role }) => role === 'user')
          .map(({ content }) => content);
      }),
    );

    expect(Math.max(...most)).toBe(1);
    expect(said).toStrictEqual(threads.map((thread) => numbers.map((at) => `${thread} ${at}`)));
  });

  test('belongs to one user', async () => {
    const both = shared();
    const app = boot(mockModel(['Hello']), both);
    const line = { prompt: 'Hi', thread: 't', user: 'ada' };
    const { run = '' } = await app.say('chat', line, opts);
    const others = [
      { ...line, user: 'bob' },
      { prompt: 'Hi', thread: 't' },
    ];
    const early = await Promise.allSettled(others.map(async (own) => app.say('chat', own, opts)));
    begin(app);
    await app.result('chat', run);
    const late = await Promise.allSettled(others.map(async (own) => app.say('chat', own, opts)));

    expect([...early, ...late]).toMatchObject(
      Array.from({ length: 4 }, () => ({ reason: expect.any(NotFoundError) as unknown })),
    );
  });
});

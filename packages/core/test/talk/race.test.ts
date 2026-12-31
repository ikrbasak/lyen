import { describe, expect, test, vi } from 'vitest';
import { createStore, mockModel } from '#src/index';
import type { Store } from '#src/index';
import { begin, boot, context, said } from '#test/talk/talk';

const line = { prompt: 'Hi', thread: 't' };
const opts = { context, id: 'm' };

type Part = 'set' | 'add';
type Slow = {
  readonly store: Store;
  readonly reached: Promise<boolean>;
  readonly go: (value: boolean) => void;
};

// Holds up, or loses, the first write whose key starts with a prefix.
function slow(inner: Store, part: Part, prefix: string, lost = false): Slow {
  const reached = Promise.withResolvers<boolean>();
  const gate = Promise.withResolvers<boolean>();
  const now = { first: true };
  async function hold(key: string): Promise<void> {
    if (now.first && key.startsWith(prefix)) {
      now.first = false;
      reached.resolve(true);
      if (lost) {
        throw new Error('The process is gone');
      }
      await gate.promise;
    }
  }
  const store: Store = {
    ...inner,
    set: async (key, value) => {
      await (part === 'set' ? hold(key) : undefined);
      await inner.set(key, value);
    },
    add: async (key, value) => {
      await (part === 'add' ? hold(key) : undefined);
      return inner.add(key, value);
    },
  };
  return { store, reached: reached.promise, go: gate.resolve };
}

describe('two processes that speak in one conversation', () => {
  test.each([
    ['is about to claim a run', 'talk/t/turn/'],
    ['has claimed a run, but not queued it', 'run/'],
  ])('agree on the run while one of them %s', async (_name, prefix) => {
    const store = createStore();
    const late = slow(store, 'add', prefix);
    const model = mockModel(['One']);
    const first = boot(model, { store: late.store }).say('chat', line, opts);
    await late.reached;
    const app = boot(model, { store });
    const second = await app.say('chat', line, { context });
    late.go(true);
    const { run = '' } = await first;
    begin(app);
    await app.result('chat', run);

    expect(second.run).toBe(run);
    expect(model.requests).toHaveLength(1);
    expect(said(model)).toStrictEqual(['Hi', 'Hi']);
  });

  test('do not repeat a message that one of them writes after it was handled', async () => {
    const store = createStore();
    const late = slow(store, 'set', 'talk/t/in/');
    const model = mockModel(['One', 'Two']);
    const app = boot(model, { store });
    await app.say('chat', line, opts);
    const again = boot(model, { store: late.store }).say('chat', line, opts);
    await late.reached;
    begin(app);
    await vi.waitFor(async () => {
      await expect(app.runs()).resolves.toStrictEqual([]);
    });
    late.go(true);
    await again;

    await expect(app.runs()).resolves.toStrictEqual([]);
    await expect(store.list('talk/t/in/')).resolves.toStrictEqual([]);
    expect(model.requests).toHaveLength(1);
  });

  test('do not run again what one of them queues after it has ended', async () => {
    const store = createStore();
    const late = slow(store, 'add', 'run/');
    const model = mockModel(['One', 'Two']);
    const first = boot(model, { store: late.store }).say('chat', line, opts);
    await late.reached;
    const app = boot(model, { store });
    begin(app);
    const { run = '' } = await app.say('chat', line, opts);
    await app.result('chat', run);
    late.go(true);
    await first;
    await vi.waitFor(async () => {
      await expect(store.list('due/')).resolves.toStrictEqual([]);
      await expect(app.runs()).resolves.toStrictEqual([]);
    });

    expect(model.requests).toHaveLength(1);
  });

  test('queue a run that is saved, but was never put into the queue', async () => {
    const store = createStore();
    const late = slow(store, 'set', 'due/', true);
    const model = mockModel(['One']);
    const app = boot(model, { store });
    begin(app);
    await vi.waitFor(async () => {
      // The worker has looked for such runs when it began, and does not do it again.
      await expect(store.list('')).resolves.toStrictEqual([]);
    });
    const failing = boot(model, { store: late.store }).say('chat', line, opts);

    await expect(failing).rejects.toThrow('The process is gone');

    const { run = '' } = await app.say('chat', line, opts);

    await expect(
      app.result('chat', run, { signal: AbortSignal.timeout(500) }),
    ).resolves.toMatchObject({ text: 'One' });
  });
});

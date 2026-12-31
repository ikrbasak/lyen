import { setTimeout } from 'node:timers/promises';
import { createKit, createMemory, mockModel, prune } from '@lyen/core';
import type { Cache, Embedder, Logger, Store, Vectors } from '@lyen/core';
import type { Case } from '#src/case';

/** What is pruned together. A backend without vectors passes those in memory. */
export type Pruning = {
  readonly store: Store;
  readonly cache: Cache;
  readonly vectors: Vectors;
};

const hour = 3_600_000;

function skip() {
  // Nothing is written.
}
const log: Logger = { debug: skip, info: skip, warn: skip, error: skip, child: () => log };

// Any schema will do, and this package has no validator.
const any = {
  '~standard': {
    version: 1,
    vendor: 'lyen',
    validate: (value: unknown) => ({ value: String(value) }),
    jsonSchema: { input: () => ({}), output: () => ({}) },
  },
} as const;
const about = { name: 'Work', description: 'Works', needs: [] } as const;
const { tool, agent, topic, start } = createKit();

const work = tool({
  ...about,
  id: 'work',
  input: any,
  run: async ({ input, step, ask, signal }) => {
    await step(async () => input);
    if (input === 'ask') {
      return String(await ask('Sure?', any));
    }
    if (input === 'hang') {
      await setTimeout(hour, undefined, { signal });
    }
    if (input === 'fail') {
      throw new Error('Failed');
    }
    return input;
  },
});
const said = topic({ id: 'said', name: 'Said', description: 'Somebody spoke', data: any });

function open(store: Store) {
  return start({ tools: { work }, store, log });
}

// Makes a run look as if nothing has happened to it for an hour.
async function change(store: Store, id: string, more: { status?: string; time?: number }) {
  const run = await store.get(`run/${id}`);
  await store.set(`run/${id}`, typeof run === 'object' ? { ...run, ...more } : run);
}

async function age(store: Store, ...names: readonly string[]) {
  for (const id of names) {
    await change(store, id, { time: Date.now() - hour });
  }
}

async function keys(store: Store) {
  const list = await store.list('');
  return list.map(({ key }) => key);
}

async function ids(store: Store, wanted?: string) {
  const list = await open(store).runs();
  return list
    .filter(({ status }) => status === (wanted ?? status))
    .map(({ id }) => id)
    .toSorted();
}

// Runs that failed, that wait for a person, and that a worker was cut off from.
async function fill(store: Store) {
  const app = open(store);
  const make = { old: 'fail', young: 'fail', asks: 'ask', cut: 'fail' };
  for (const [id, input] of Object.entries(make)) {
    await Promise.allSettled([app.run('work', input, { id })]);
  }
  await change(store, 'cut', { status: 'running' });
  await age(store, 'old', 'asks', 'cut');
}

const embedder: Embedder = { id: 'one', embed: async (texts) => texts.map(() => [1, 0]) };

/** What removing old data must do on every store and cache. */
export const pruning: readonly Case<Pruning>[] = [
  {
    name: 'nothing goes that was not named',
    run: async ({ store }) => {
      await fill(store);
      const before = await keys(store);
      const gone = await prune({ store });
      const after = await keys(store);
      return [gone, after.length === before.length];
    },
    expected: [{ runs: 0, results: 0, events: 0, cache: 0 }, true],
  },
  {
    name: 'an old run that failed goes with its progress, and one that waits or runs stays',
    run: async ({ store }) => {
      await fill(store);
      const { runs } = await prune({ store, runs: { age: hour / 2 } });
      const left = await keys(store);
      return [runs, await ids(store), left.filter((key) => key.includes('old'))];
    },
    expected: [1, ['asks', 'cut', 'young'], []],
  },
  {
    name: 'a run that waits goes if that was asked for',
    run: async ({ store }) => {
      await fill(store);
      await prune({ store, runs: { age: hour / 2, status: ['paused', 'running'] } });
      return ids(store);
    },
    expected: ['old', 'young'],
  },
  {
    name: 'a run that a worker has stays, whatever was asked for',
    run: async ({ store }) => {
      const app = open(store);
      const id = await app.queue('work', 'hang', { id: 'busy' });
      const worker = app.work({ poll: 5 });
      for (let active = 0; active === 0;) {
        await setTimeout(5);
        const running = await ids(store, 'running');
        active = running.length;
      }
      await age(store, id);
      const { runs } = await prune({ store, runs: { age: 0, status: ['running'] } });
      const left = await ids(store);
      await worker.stop({ wait: 0 });
      return [runs, left];
    },
    expected: [0, ['busy']],
  },
  {
    name: 'many runs go in small steps, and each once if two do it at a time',
    run: async ({ store }) => {
      const app = open(store);
      const all = Array.from({ length: 60 }, async (_item, at) =>
        app.run('work', 'fail', { id: `r${at}` }),
      );
      await Promise.allSettled(all);
      const opts = { store, runs: { age: 0 }, batch: 7 };
      const [left, right] = await Promise.all([prune(opts), prune(opts)]);
      const list = await keys(store);
      return [left.runs + right.runs, list];
    },
    expected: [60, []],
  },
  {
    name: 'old results go, also before their time is over',
    run: async ({ store }) => {
      const app = open(store);
      const id = await app.queue('work', 'done');
      const worker = app.work({ poll: 5 });
      const kept = await app.result('work', id);
      const first = await prune({ store, results: { age: hour } });
      const again = await app.result('work', id);
      const second = await prune({ store, results: { age: 0 } });
      await worker.stop();
      const [res] = await Promise.allSettled([app.result('work', id)]);
      return [kept, first.results, again, second.results, res.status];
    },
    expected: ['done', 0, 'done', 1, 'rejected'],
  },
  {
    name: 'old events go',
    run: async ({ store }) => {
      const app = open(store);
      await app.send(said, 'a');
      await app.send(said, 'b');
      const first = await prune({ store, events: { age: hour } });
      const second = await prune({ store, events: { age: 0 } });
      return [first.events, second.events, await keys(store)];
    },
    expected: [0, 2, []],
  },
  {
    name: 'values of a cache go once their time is over',
    run: async ({ store, cache }) => {
      await Promise.all(['a', 'b', 'c'].map(async (key) => cache.set(key, key, 1)));
      await cache.set('long', 'kept', hour);
      await setTimeout(10);
      await prune({ store, cache, batch: 2 });
      const all = await Promise.all(['a', 'b', 'c', 'long'].map(async (key) => cache.get(key)));
      return [all, (await cache.clean?.(9)) ?? 0];
    },
    expected: [[undefined, undefined, undefined, 'kept'], 0],
  },
  {
    name: 'old conversations go with their vectors, and one in use stays whole',
    run: async ({ store, vectors }) => {
      const memory = createMemory({ store, recall: { embedder, vectors } });
      const model = mockModel(['one', 'two', 'three', 'four']);
      const chat = agent({
        id: 'chat',
        name: 'Chat',
        description: 'Chats',
        instructions: '',
        model,
        memory,
      });
      const app = start({ agents: { chat }, store, log });
      const say = async (thread: string) => app.run('chat', { prompt: 'Hi', thread, user: thread });
      await say('used');
      await say('old');
      await say('other');
      await setTimeout(20);
      const mark = Date.now();
      await setTimeout(20);
      await say('used');
      const gone = await memory.prune({ age: Date.now() - mark, batch: 1 });
      const left = await memory.threads.turns('used');
      const found = await vectors.find({ vector: [1, 0], top: 9 });
      const list = await store.list('');
      return [
        gone,
        left.length,
        found.map(({ data }) => data.thread),
        list.filter(({ key }) => /old|other/u.test(key)),
      ];
    },
    expected: [2, 2, ['used', 'used'], []],
  },
];

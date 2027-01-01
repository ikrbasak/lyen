import { setTimeout } from 'node:timers/promises';
import { createKit, createMemory, mockModel } from '@lyen/core';
import type { Events, Heard, Logger, Message, Model, SayOptions, Store } from '@lyen/core';
import type { Case } from '#src/case';

type Side = { readonly store: Store; readonly events?: Events };

/** Two processes that share a backend. */
export type Talk = readonly [Side, Side];

const cfg = { slow: 5, tries: 1000, wait: 10, hour: 3_600_000 } as const;

function skip() {
  // Nothing is written.
}
const log: Logger = { debug: skip, info: skip, warn: skip, error: skip, child: () => log };
const { agent, start } = createKit();
const line = { thread: 't', user: 'ada' } as const;

// Notes how many answers are written at once, by all processes.
function slow(model: Model, now: { active: number; most: number }): Model {
  return {
    id: 'slow',
    async *stream(req) {
      now.active += 1;
      now.most = Math.max(now.most, now.active);
      try {
        await setTimeout(cfg.slow);
        yield* model.stream(req);
      } finally {
        now.active -= 1;
      }
    },
  };
}

// Answers the second time only. `now` counts the calls.
function stuck(model: Model, now: { calls: number }): Model {
  return {
    id: 'stuck',
    async *stream(req) {
      now.calls += 1;
      if (now.calls === 1) {
        await setTimeout(cfg.hour, undefined, { signal: req.signal });
      }
      yield* model.stream(req);
    },
  };
}

function open({ store, events }: Side, model: Model) {
  const memory = createMemory({ store });
  const about = { name: 'Chat', description: 'Chats', instructions: '', model, memory };
  const chat = agent({ ...about, id: 'chat' });
  const app = start({ agents: { chat }, store, ...(events && { events }), log });
  const say = async (prompt: string, opts: SayOptions = {}) =>
    app.say('chat', { ...line, prompt }, opts);
  return { app, memory, say };
}

type Process = ReturnType<typeof open>;

// Works in both processes until the work is done.
async function during<TData>(all: readonly Process[], work: () => Promise<TData>): Promise<TData> {
  const workers = all.map(({ app }) => app.work({ poll: cfg.slow }));
  try {
    return await work();
  } finally {
    await Promise.all(workers.map(async (worker) => worker.stop()));
  }
}

function texts(messages: readonly Message[]) {
  return messages
    .filter(({ role }) => role === 'user')
    .flatMap(({ content }) => (typeof content === 'string' ? [content] : []));
}

async function heard({ memory }: Process) {
  const turns = await memory.threads.turns(line.thread);
  return turns.flatMap(({ messages }) => texts(messages));
}

// Looks again and again, until there is something.
async function poll<TData>(look: () => Promise<TData | undefined>): Promise<TData> {
  const { tries, wait } = cfg;
  for (let left = tries; left > 0; left -= 1) {
    const found = await look();
    if (found !== undefined) {
      return found;
    }
    await setTimeout(wait);
  }
  throw new Error('Nothing came');
}

// Waits until so many messages have an answer.
async function until(one: Process, count: number) {
  return poll(async () => {
    const all = await heard(one);
    return all.length >= count ? all : undefined;
  });
}

/** What a conversation must do in two processes that share a backend. */
export const talking: readonly Case<Talk>[] = [
  {
    name: 'one run at a time reads each message once, in order',
    run: async ([one, two]) => {
      const now = { active: 0, most: 0 };
      const model = slow(mockModel(Array.from({ length: 12 }, () => 'Yes')), now);
      const [left, right] = [open(one, model), open(two, model)];
      const names = ['1', '2', '3', '4'];
      return during([left, right], async () => {
        const send = async (side: Process, by: string) => {
          for (const name of names) {
            await side.say(by + name, { id: by + name });
          }
        };
        await Promise.all([send(left, 'a'), send(right, 'b')]);
        const all = await until(left, names.length + names.length);
        const of = (by: string) => all.filter((text) => text.startsWith(by));
        return [of('a'), of('b'), now.most];
      });
    },
    expected: [['a1', 'a2', 'a3', 'a4'], ['b1', 'b2', 'b3', 'b4'], 1],
  },
  {
    name: 'a message that both processes send is handled once',
    run: async ([one, two]) => {
      const model = mockModel(['Yes', 'Yes', 'Yes']);
      const [left, right] = [open(one, model), open(two, model)];
      return during([left, right], async () => {
        await Promise.all([left.say('Hi', { id: 'a' }), right.say('Hi', { id: 'a' })]);
        await until(left, 1);
        // The message is read a moment before its run ends, and `say` names a run that is active.
        await poll(async () => {
          const runs = await right.app.runs();
          return runs.length === 0 ? runs : undefined;
        });
        const again = await right.say('Hi', { id: 'a' });
        await right.say('Bye', { id: 'b' });
        return [again, await until(right, 2)];
      });
    },
    expected: [{ id: 'a' }, ['Hi', 'Bye']],
  },
  {
    name: 'a message interrupts a run in the other process',
    run: async ([one, two]) => {
      const model = mockModel(['Fine']);
      const now = { calls: 0 };
      const [left, right] = [open(one, stuck(model, now)), open(two, model)];
      return during([left], async () => {
        const first = await right.say('Think');
        // Before the first call of the model, a run only reads the message, and interrupts nothing.
        await poll(async () => (now.calls > 0 ? now : undefined));
        const second = await right.say('No, stop', { busy: 'stop' });
        return [first.run === second.run, await until(right, 2)];
      });
    },
    expected: [true, ['Think', 'No, stop']],
  },
  {
    name: 'one process hears the runs of the other',
    run: async ([one, two]) => {
      const model = mockModel(['One', 'Two']);
      const [left, right] = [open(one, model), open(two, model)];
      const all: Heard[] = [];
      const stop = new AbortController();
      const read = async () => {
        for await (const item of right.app.listen('chat', line, { signal: stop.signal })) {
          all.push(item);
          if (all.filter(({ type }) => type === 'ended').length === 2) {
            stop.abort();
          }
        }
      };
      return during([left], async () => {
        const done = read();
        await left.say('a');
        await until(left, 1);
        await left.say('b');
        await done;
        return [
          texts(all.flatMap((item) => (item.type === 'message' ? [item.message] : []))),
          new Set(all.map(({ run }) => run)).size,
        ];
      });
    },
    expected: [['a', 'b'], 2],
  },
];

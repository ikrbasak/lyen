import { onTestFinished } from 'vitest';
import { z } from 'zod';
import { createEvents, createKit, createMemory, createStore } from '#src/index';
import type {
  Agent,
  App,
  Events,
  Logger,
  Memory,
  MockModel,
  Model,
  ModelPart,
  Schema,
  Store,
  Tool,
  Tracer,
  WorkSettings,
  Worker,
} from '#src/index';
import { log } from '#test/log';
import { photo } from '#test/photo';

export type Deps = {
  hook: (input: string, signal: AbortSignal) => Promise<string>;
  person: { readonly name: string };
};

const kit = createKit<Deps>();
export const words: Schema<string> = z.string();

type Work = Tool<Deps, 'hook', Schema<string>, string>;

export const work: Work = kit.tool({
  id: 'work',
  name: 'Work',
  description: 'Works',
  input: words,
  needs: ['hook'],
  run: async ({ input, deps, signal }) => deps.hook(input, signal),
});
export const sure: Work = kit.tool({
  ...work,
  id: 'sure',
  name: 'Sure',
  run: async ({ input, ask, deps, signal }) => {
    const answer = await ask(input, words);
    return deps.hook(answer, signal);
  },
});
export const aside: Work = kit.tool({ ...sure, id: 'aside', name: 'Aside', background: true });
export const nap: Work = kit.tool({
  ...work,
  id: 'nap',
  name: 'Nap',
  run: async ({ sleep }) => {
    await sleep(3_600_000);
    return 'slept';
  },
});

// Its picture comes in a message of its own.
export const later: typeof photo = kit.tool({
  ...photo,
  id: 'later',
  name: 'Later',
  background: true,
});

export type Chat = Agent<Deps, 'hook' | 'person', string>;
export type Process = App<{ readonly chat: Chat; readonly other: Chat }, Pick<Deps, 'person'>>;

type More = {
  readonly hook?: Deps['hook'];
  readonly store?: Store;
  readonly events?: Events;
  readonly log?: Logger;
  readonly approve?: boolean;
  readonly memory?: Memory;
  readonly trace?: Tracer;
};

async function echo(input: string): Promise<string> {
  return input;
}

export const context: Pick<Deps, 'person'> = { person: { name: 'Ada' } };

// Another process each time, if it gets the same store.
export function boot(model: Model, more: More = {}): Process {
  const { hook = echo, store = createStore(), events, approve = false } = more;
  const about = {
    name: 'Chat',
    description: 'Chats',
    instructions: '',
    model,
    memory: more.memory ?? createMemory({ store }),
    needs: ['person'],
    tools: { work, sure, aside, nap, photo, later },
    approve,
  } as const;
  const chat = kit.agent({ ...about, id: 'chat' });
  const other = kit.agent({ ...about, id: 'other' });
  return kit.start({
    agents: { chat, other },
    context: ['person'],
    deps: { hook },
    store,
    ...(events && { events }),
    ...(more.trace && { trace: more.trace }),
    log: more.log ?? log,
  });
}

export function shared(): { readonly store: Store; readonly events: Events } {
  return { store: createStore(), events: createEvents() };
}

type Workable = { readonly work: (opts?: WorkSettings) => Worker };

// Starts a worker that ends with the test.
export function begin(app: Workable): Worker {
  const worker = app.work({ poll: 5 });
  onTestFinished(async () => worker.stop({ wait: 0 }));
  return worker;
}

// What people said, in the last request of the model or the one at a position.
export function said(model: MockModel, at = -1): readonly unknown[] {
  return (model.requests.at(at)?.messages ?? [])
    .filter(({ role }) => role === 'user')
    .map(({ content }) => content);
}

// Waits for the signal, or for the gate, before the answer at a position.
export function held(
  model: Model,
  at: number,
  gate: Promise<unknown>,
): Model & {
  readonly asked: Promise<boolean>;
} {
  const { promise: asked, resolve } = Promise.withResolvers<boolean>();
  const now = { count: 0 };
  return {
    id: 'held',
    asked,
    async *stream(req): AsyncGenerator<ModelPart> {
      const own = now.count === at;
      now.count += 1;
      if (own) {
        resolve(true);
        const cut = Promise.withResolvers<never>();
        req.signal.addEventListener('abort', () => {
          cut.reject(req.signal.reason);
        });
        await Promise.race([gate, cut.promise]);
      }
      yield* model.stream(req);
    },
  };
}

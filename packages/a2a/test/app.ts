import { createEvents, createKit, createMemory, createStore } from '@lyen/core';
import type { Events, Logger, Model, ModelPart, Store } from '@lyen/core';
import { onTestFinished } from 'vitest';
import { z } from 'zod';
import { createServer } from '#src/index';
import type { Server, ServerOptions } from '#src/index';
import { log } from '#test/log';

type Deps = { readonly hook: (input: string, signal: AbortSignal) => Promise<string> };

const { tool, agent, start } = createKit<Deps>();

const refund = tool({
  id: 'refund',
  name: 'Refund',
  description: 'Pays money back',
  input: z.object({ amount: z.number() }),
  needs: ['hook'],
  approve: true,
  run: async ({ input, deps, signal }) => deps.hook(`refund ${input.amount}`, signal),
});
const ask = tool({
  id: 'ask',
  name: 'Ask',
  description: 'Asks a person',
  input: z.unknown(),
  needs: ['hook'],
  run: async ({ input, ask: pose, deps, signal }) =>
    deps.hook(await pose(input, z.string().max(20)), signal),
});
const work = tool({
  id: 'work',
  name: 'Work',
  description: 'Works',
  input: z.string(),
  needs: ['hook'],
  run: async ({ input, deps, signal }) => deps.hook(input, signal),
});

export type Setup = {
  readonly model: Model;
  readonly store?: Store;
  readonly events?: Events;
  readonly hook?: Deps['hook'];
  readonly log?: Logger;
  readonly server?: Partial<ServerOptions>;
};

/** A process of an app that offers one agent. */
export type Site = {
  readonly server: Server;
  readonly store: Store;
  /** The app, for what someone on its side does. */
  readonly answer: (id: string, value: unknown) => Promise<void>;
  /** Starts a worker, and resolves to what ends it at once, as a stop of the process does. */
  readonly work: () => () => Promise<void>;
};

async function echo(input: string): Promise<string> {
  return input;
}

export function boot(setup: Setup): Site {
  const { model, store = createStore(), events = createEvents(), hook = echo } = setup;
  const own = setup.log ?? log;
  const helper = agent({
    id: 'helper',
    name: 'Helper',
    description: 'Helps',
    instructions: 'Help.',
    model,
    memory: createMemory({ store }),
    tools: { refund, ask, work },
  });
  const app = start({ agents: { helper }, deps: { hook }, store, events, log: own });
  const server = createServer(app, 'helper', {
    id: 'desk',
    name: 'Desk',
    description: 'Helps customers',
    url: 'http://127.0.0.1/a2a',
    store,
    log: own,
    retry: { max: 0 },
    ...setup.server,
  });
  const res: Site = {
    server,
    store,
    answer: app.answer,
    work: (): (() => Promise<void>) => {
      const worker = app.work({ poll: 10 });
      const stop = async (): Promise<void> => worker.stop({ wait: 0 });
      onTestFinished(stop);
      return stop;
    },
  };
  return res;
}

// Stops in the middle of its first answer, until the gate opens.
export function halting(model: Model, gate: Promise<unknown>): Model {
  const now = { count: 0 };
  return {
    id: 'halting',
    async *stream(req): AsyncGenerator<ModelPart> {
      let first = now.count === 0;
      now.count += 1;
      for await (const part of model.stream(req)) {
        yield part;
        if (first) {
          first = false;
          await gate;
        }
      }
    },
  };
}

/** Work that a test holds up, and what became of it. */
export type Held = {
  readonly hook: Deps['hook'];
  /** Resolves when it has begun. */
  readonly begun: Promise<unknown>;
  readonly open: (data: string) => void;
};

export function held(): Held {
  const [begun, gate] = [Promise.withResolvers<boolean>(), Promise.withResolvers<string>()];
  return {
    begun: begun.promise,
    open: gate.resolve,
    hook: async (_input, signal): Promise<string> => {
      begun.resolve(true);
      const { promise, reject } = Promise.withResolvers<string>();
      signal.addEventListener('abort', () => {
        reject(signal.reason);
      });
      return Promise.race([gate.promise, promise]);
    },
  };
}

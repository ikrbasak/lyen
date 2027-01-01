import { createEvents, createKit, createMemory, createStore } from '@lyen/core';
import type { Events, Logger, Model, ModelPart, Store } from '@lyen/core';
import { onTestFinished } from 'vitest';
import { z } from 'zod';
import { createServer } from '#src/index';
import type { Server, ServerOptions } from '#src/index';
import { log } from '#test/log';

type Deps = {
  readonly folder: string;
  readonly hook: (input: string, signal: AbortSignal) => Promise<string>;
};

const { tool, agent, start } = createKit<Deps>();

const remove = tool({
  id: 'remove',
  name: 'Remove',
  description: 'Deletes a file',
  input: z.object({ path: z.string() }),
  needs: ['hook'],
  approve: true,
  run: async ({ input, deps, signal }) => deps.hook(`removed ${input.path}`, signal),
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
const where = tool({
  id: 'where',
  name: 'Where',
  description: 'Says which folder is open',
  input: z.object({}),
  needs: ['folder'],
  run: async ({ deps }) => deps.folder,
});

export type Setup = {
  readonly model: Model;
  readonly store?: Store;
  readonly events?: Events;
  readonly hook?: Deps['hook'];
  readonly log?: Logger;
  readonly server?: Partial<ServerOptions<{ folder: string }>>;
};

/** A process of an app that offers one agent. */
export type Site = {
  readonly server: Server;
  readonly store: Store;
  /** Starts a worker, and resolves to what ends it at once, as a stop of the process does. */
  readonly work: () => () => Promise<void>;
};

async function echo(input: string): Promise<string> {
  return input;
}

export function boot(setup: Setup): Site {
  const { model, store = createStore(), events = createEvents(), hook = echo } = setup;
  const own = setup.log ?? log;
  const memory = createMemory({ store });
  const coder = agent({
    id: 'coder',
    name: 'Coder',
    description: 'Writes code',
    instructions: 'Help.',
    model,
    memory,
    tools: { remove, ask, work, where },
  });
  const app = start({
    agents: { coder },
    context: ['folder'],
    deps: { hook },
    store,
    events,
    log: own,
  });
  const server = createServer(app, 'coder', {
    id: 'desk',
    name: 'Desk',
    description: 'Works on code',
    store,
    memory,
    log: own,
    context: ({ cwd }) => ({ folder: cwd }),
    ...setup.server,
  });
  const res: Site = {
    server,
    store,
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
  /** Resolves when it was told to stop. */
  readonly ended: Promise<unknown>;
};

export function held(): Held {
  const [begun, ended] = [Promise.withResolvers<boolean>(), Promise.withResolvers<string>()];
  return {
    begun: begun.promise,
    ended: ended.promise,
    hook: async (_input, signal): Promise<string> => {
      begun.resolve(true);
      const { promise, reject } = Promise.withResolvers<string>();
      signal.addEventListener('abort', () => {
        ended.resolve('stopped');
        reject(signal.reason);
      });
      return promise;
    },
  };
}

import { createEvents, createKit, createMemory, createStore } from '@lyen/core';
import type { Events, Logger, Model, ModelPart, Store, WorkSettings } from '@lyen/core';
import { onTestFinished } from 'vitest';
import { z } from 'zod';
import { createChat } from '#src/index';
import type { Chat, ChatOptions, ChatWork, Platform } from '#src/index';
import { log } from '#test/log';

type Deps = { readonly hook: (input: string) => Promise<string> };

const { tool, agent, start } = createKit<Deps>();
const words = z.string();

const refund = tool({
  id: 'refund',
  name: 'Refund',
  description: 'Pays money back',
  input: z.object({ amount: z.number(), note: z.string().optional() }),
  needs: ['hook'],
  approve: true,
  run: async ({ input, deps }) => deps.hook(`refund ${input.amount}`),
});
const ask = tool({
  id: 'ask',
  name: 'Ask',
  description: 'Asks a person',
  input: z.unknown(),
  needs: ['hook'],
  run: async ({ input, ask: pose, deps }) => deps.hook(await pose(input, words)),
});

export type Setup = {
  readonly platform: Platform;
  readonly model: Model;
  readonly store?: Store;
  readonly events?: Events;
  readonly hook?: Deps['hook'];
  readonly log?: Logger;
  readonly chat?: Partial<ChatOptions<object>>;
};

/** A process of an app with one agent and one chat. */
export type Site = { readonly chat: Chat; readonly work: (opts?: ChatWork) => void };

async function echo(input: string): Promise<string> {
  return input;
}

type Stops = { readonly stop: () => Promise<void> };

function ends({ stop }: Stops): void {
  onTestFinished(stop);
}

export function boot(setup: Setup): Site {
  const { platform, model, store = createStore(), events = createEvents(), hook = echo } = setup;
  const own = setup.log ?? log;
  const helper = agent({
    id: 'helper',
    name: 'Helper',
    description: 'Helps',
    instructions: 'Help.',
    model,
    memory: createMemory({ store }),
    tools: { refund, ask },
  });
  const app = start({ agents: { helper }, deps: { hook }, store, events, log: own });
  const chat = createChat(app, 'helper', {
    id: 'team',
    name: 'Team',
    description: 'Answers a team',
    platform,
    store,
    log: own,
    allow: ({ author }) => author.id === 'U1',
    ...setup.chat,
  });
  const res: Site = {
    chat,
    work: (opts) => {
      const settings: WorkSettings = { poll: 10 };
      const worker = app.work(settings);
      ends({ stop: async () => worker.stop({ wait: 0 }) });
      ends(chat.work({ poll: 20, ...opts }));
    },
  };
  return res;
}

// Stops in the middle of its answer at a position, until the gate opens.
export function halting(model: Model, gate: Promise<unknown>, at = 0): Model {
  const now = { count: 0 };
  return {
    id: 'halting',
    async *stream(req): AsyncGenerator<ModelPart> {
      const own = now.count === at;
      now.count += 1;
      const parts = model.stream(req);
      let first = own;
      for await (const part of parts) {
        yield part;
        if (first) {
          first = false;
          await gate;
        }
      }
    },
  };
}

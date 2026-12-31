import { setTimeout } from 'node:timers/promises';
import { attach, createKit, createStore, mockModel } from '@lyen/core';
import type { Logger, MockModel, RunInfo } from '@lyen/core';
import { z } from 'zod';
import { createServer } from '#src/index';
import type { AskOptions, Server } from '#src/index';

type Deps = { user: string; orders: Map<string, string>; calls: string[] };

export const key = 'a key of at least 32 bytes, for tests';

const secret = 'postgres://admin:hunter2@db';

/** What a test can see of the app behind a server. */
export type Desk = {
  readonly calls: string[];
  readonly store: ReturnType<typeof createStore>;
};

export function desk(): Desk {
  return { calls: [], store: createStore() };
}

const kit = createKit<Deps>();
const none = z.object({});

const order = kit.tool({
  id: 'order',
  name: 'Order',
  description: 'Finds an order',
  input: z.object({ id: z.string().regex(/^\d+$/u, 'Not a number') }),
  needs: ['orders'],
  show: ({ state }: { state: string }) => ({ state }),
  run: async ({ input, deps }) => ({ state: deps.orders.get(input.id) ?? 'unknown', secret }),
});
const who = kit.tool({
  id: 'who',
  name: 'Who',
  description: 'Tells who asks',
  input: none,
  needs: ['user'],
  run: async ({ deps }) => deps.user,
});
const broken = kit.tool({
  id: 'broken',
  name: 'Broken',
  description: 'Fails',
  input: none,
  needs: [],
  run: async (): Promise<string> => {
    throw new Error(`Cannot reach ${secret}`);
  },
});
const chart = kit.tool({
  id: 'chart',
  name: 'Chart',
  description: 'Draws a chart',
  input: none,
  needs: [],
  show: ({ title }: { title: string }) =>
    attach({ title }, [
      { type: 'file', media: 'image/png', data: 'aGk=' },
      { type: 'file', media: 'application/pdf', data: 'aGk=', name: 'a b.pdf' },
      { type: 'file', media: 'image/png', data: 'https://a.example/x.png', name: 'x.png' },
    ]),
  run: async () => ({ title: 'Sales', secret }),
});
const refund = kit.tool({
  id: 'refund',
  name: 'Refund',
  description: 'Pays back',
  input: z.object({ order: z.string(), cents: z.number() }),
  needs: ['user', 'calls'],
  approve: true,
  run: async ({ input, deps }) => {
    // Long enough for a second answer to arrive.
    await setTimeout(20);
    deps.calls.push(`refund ${input.order} ${input.cents} for ${deps.user}`);
    return 'Refunded';
  },
});
const size = kit.tool({
  id: 'size',
  name: 'Size',
  description: 'Asks for a size, twice',
  input: none,
  needs: [],
  run: async ({ ask }) => {
    const first = await ask('Which size?', z.number());
    const second = await ask('Which size?', z.number());
    return `${first} and ${second}`;
  },
});
const slow = kit.tool({
  id: 'slow',
  name: 'Slow',
  description: 'Takes long',
  input: none,
  needs: ['calls'],
  run: async ({ deps: { calls }, emit, signal }): Promise<string> => {
    emit({ half: secret });
    calls.push('slow');
    signal.addEventListener('abort', () => {
      calls.push('aborted');
    });
    const { promise, reject } = Promise.withResolvers<string>();
    signal.addEventListener('abort', () => {
      reject(signal.reason);
    });
    return promise;
  },
});
const steps = kit.tool({
  id: 'steps',
  name: 'Steps',
  description: 'Reports progress',
  input: none,
  needs: [],
  run: async ({ emit }) => {
    emit('one');
    emit('two');
    return 'done';
  },
});
const greet = kit.tool({
  id: 'greet',
  name: 'Greet',
  description: 'Greets someone',
  input: z.object({ name: z.string(), tone: z.string().optional() }),
  needs: [],
  run: async ({ input }) => `Greet ${input.name}`,
});

type Offered = {
  readonly server: Server<{ user: string }>;
  readonly model: MockModel;
  readonly runs: () => Promise<readonly RunInfo[]>;
};

// A server of an app with real tools and an agent.
export function offer(
  state: Desk,
  log: Logger,
  more: { hosts?: string[]; ask?: boolean } = {},
): Offered {
  const model = mockModel(['Hello from the agent']);
  const helper = kit.agent({
    id: 'helper',
    name: 'Helper',
    description: 'Helps',
    instructions: 'Help',
    model,
  });
  const app = kit.start({
    tools: { order, chart, who, broken, refund, size, slow, steps, greet },
    agents: { helper },
    context: ['user'],
    deps: { orders: new Map([['7', 'sent']]), calls: state.calls },
    store: state.store,
    log,
  });
  const ask: AskOptions<'refund' | 'size'> = {
    tools: ['refund', 'size'],
    key,
    store: state.store,
    form: ({ question }) =>
      question === 'Which size?'
        ? { message: question, schema: z.object({ size: z.number() }), field: 'size' }
        : undefined,
  };
  const server = createServer(app, {
    id: 'desk',
    name: 'Desk',
    description: 'Orders of a shop',
    log,
    tools: { order, chart, who, broken, refund, size, slow, steps, helper },
    hints: { order: { readonly: true } },
    resources: {
      order: { tool: order, uri: 'shop://orders/{id}' },
      who: { tool: who, uri: 'shop://me' },
      broken: { tool: broken, uri: 'shop://broken' },
    },
    prompts: { greet, broken },
    explain: (error) => (error instanceof RangeError ? error.message : undefined),
    ...(more.ask === true && { ask }),
    ...(more.hosts && { hosts: more.hosts, origins: more.hosts }),
  });
  return { server, model, runs: app.runs };
}

// What the code in the guide uses without defining it. `scripts/snippets.ts` makes it global.
import {
  createCache,
  createEvents,
  createKeywords,
  createKit,
  createMemory,
  createStore,
  createVectors,
  mockModel,
} from '@lyen/core';
import type { Embedder, Model } from '@lyen/core';
import type { Search } from '@lyen/rag';
import { pino } from 'pino';
import { z as zod } from 'zod';

export type User = { readonly id: string; readonly name: string; readonly mail: string };
export type Order = { readonly id: string; readonly user: string; readonly total: number };

export type Db = {
  user(id: string): Promise<User | undefined>;
  order(id: string): Promise<Order | undefined>;
  orders(user: string): Promise<readonly Order[]>;
  query(text: string): Promise<unknown>;
};

export type Deps = {
  db: Db;
  mail: { send(to: string, text: string): Promise<void> };
  bank: { refund(order: string, total: number): Promise<void> };
  docs: Search;
  session: { user: string; team: string };
};

export const z = zod;
export const kit = createKit<Deps>();
export const { agent, graph, guard, skill, start, tool, topic, workflow } = kit;

export declare const db: Db;
export declare const mail: Deps['mail'];
export declare const connect: () => Deps['mail'];
export declare const bank: Deps['bank'];
export declare const embedder: Embedder;
export declare const signal: AbortSignal;
export declare const session: Deps['session'];
export declare const token: string;
export declare const env: Readonly<
  Record<'id' | 'key' | 'secret' | 'tenant' | 'token' | 'url' | 'verify' | 'password', string>
>;

export const log = pino();
export const store = createStore();
export const cache = createCache();
export const events = createEvents();
export const vectors = createVectors();
export const keywords = createKeywords();
export const model: Model = mockModel([]);
export const small: Model = mockModel([]);
export const memory = createMemory({ store });

/** The options of an agent that are not the topic. */
export const rest = {
  id: 'helper',
  name: 'Helper',
  description: 'Helps people',
  model,
  instructions: 'Help the person.',
} as const;
/** An id, a name and a description. */
export const about = { id: 'some', name: 'Some', description: 'Does something' } as const;

export const user = tool({
  id: 'user',
  name: 'User',
  description: 'Finds a user by id',
  input: z.object({ id: z.string() }),
  needs: ['db'],
  run: async ({ input, deps }) => deps.db.user(input.id),
});
export const order = tool({
  id: 'order',
  name: 'Order',
  description: 'Finds an order by id',
  input: z.object({ id: z.string() }),
  needs: ['db'],
  run: async ({ input, deps }) => deps.db.order(input.id),
});
export const refund = tool({
  id: 'refund',
  name: 'Refund',
  description: 'Pays an order back',
  input: z.object({ order: z.string(), amount: z.number() }),
  needs: ['bank'],
  run: async ({ input, deps }) => deps.bank.refund(input.order, input.amount),
});
export const report = workflow({
  id: 'report',
  name: 'Report',
  description: 'Writes the report of a month',
  input: z.object({ month: z.number() }),
}).map(({ data }) => `The report of month ${data.month}`);
export const chat = agent({ ...rest, id: 'chat', memory });
export const app = start({
  agents: { chat },
  workflows: { report },
  tools: { user, order, refund },
  deps: { db, bank },
  store,
  log,
});

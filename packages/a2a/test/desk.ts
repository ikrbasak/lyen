import { createEvents, createKit, createStore } from '@lyen/core';
import type { App, Store } from '@lyen/core';
import { onTestFinished } from 'vitest';
import { createClient } from '#src/index';
import type { AgentTool, Client, ClientOptions } from '#src/index';
import { log } from '#test/log';

const { start } = createKit();

export function client(url: string, more: Partial<ClientOptions> = {}): Client {
  return createClient({
    id: 'travel',
    name: 'Travel agent',
    description: 'Plans trips',
    url,
    log,
    poll: 5,
    ...more,
  });
}

/** An app of ours that uses an agent of someone else. */
export type Office = {
  readonly app: App<{ travel: AgentTool }>;
  readonly store: Store;
  /** Starts a worker, and returns what ends it at once. */
  readonly work: () => () => Promise<void>;
};

export function office(travel: Client, store: Store = createStore()): Office {
  const tools = { travel: travel.tool({ approve: false }) };
  const app = start({ tools, store, events: createEvents(), log });
  return {
    app,
    store,
    work: (): (() => Promise<void>) => {
      const worker = app.work({ poll: 10 });
      const stop = async (): Promise<void> => worker.stop({ wait: 0 });
      onTestFinished(stop);
      return stop;
    },
  };
}

import { createKit, createStore } from '@lyen/core';
import type { Agent, App, Kit, MockModel, ModelRequest, Store, Turn } from '@lyen/core';
import { browserTools, secretTool, uploadTool } from '#src/index';
import type { BrowserToolsOptions, Pages, View } from '#src/index';
import { log } from '#test/log';
import { at } from '#test/set';

export type Deps = { web: Pages; user: string };
type Key = 'web' | 'user';
type Approve = BrowserToolsOptions<Deps, Key>['approve'];
type Shop = App<{ buyer: Agent<Deps, Key, string> }, Pick<Deps, 'user'>>;

export const kit: Kit<Deps> = createKit<Deps>();
export const password = 'open sesame';
export const ada = { context: { user: 'ada' } } as const;

type Plan = {
  readonly approve?: Approve;
  readonly store?: Store;
  /** The hosts that get the password and the file. */
  readonly hosts?: readonly string[];
};

export function buyer(model: MockModel, web: Pages, plan: Plan = {}): Shop {
  const { approve = false, store = createStore(), hosts = [] } = plan;
  const setup = {
    id: 'web',
    name: 'Web',
    needs: ['web', 'user'],
    open: ({ deps }: { readonly deps: Deps }) => deps.web.within(deps.user),
    approve,
  } as const;
  const file = { name: 'a.txt', media: 'text/plain', data: new Uint8Array(1), hosts };
  const agent = kit.agent({
    id: 'buyer',
    name: 'Buyer',
    description: 'Buys',
    instructions: 'Buy.',
    model,
    tools: {
      ...browserTools(kit, { ...setup, description: 'A shop' }),
      secret: secretTool(kit, {
        ...setup,
        secrets: { shop: { description: 'Its password', hosts, value: () => password } },
      }),
      upload: uploadTool(kit, {
        ...setup,
        files: { contract: { description: 'The contract', read: () => file } },
      }),
    },
  });
  const agents = { buyer: agent };
  const app = kit.start({ agents, deps: { web }, context: ['user'], store, log });
  return app;
}

function isview(data: unknown): data is View {
  return typeof data === 'object' && data !== null && 'page' in data && 'text' in data;
}

// What the model sees of the page now.
function seen({ messages }: ModelRequest): View {
  const views = messages.flatMap((message) =>
    message.role === 'tool'
      ? message.content.map(({ data }) => data).filter((data) => isview(data))
      : [],
  );
  return views.at(-1) ?? { page: 'none', url: '', title: '', text: '' };
}

// Uses a tool with an element of the page that the model has read last.
export function use(
  name: string,
  words: string,
  more: Readonly<Record<string, unknown>> = {},
): (req: ModelRequest) => Turn {
  return (req) => {
    const view = seen(req);
    return [{ name, input: { page: view.page, ...at(view, words), ...more } }];
  };
}

// Uses a tool with the page alone.
export function on(
  name: string,
  more: Readonly<Record<string, unknown>> = {},
): (req: ModelRequest) => Turn {
  return (req) => [{ name, input: { page: seen(req).page, ...more } }];
}

export function results(model: MockModel, step: number): readonly unknown[] {
  const message = model.requests[step]?.messages.at(-1);
  return message?.role === 'tool' ? message.content.map(({ data }) => data) : [];
}

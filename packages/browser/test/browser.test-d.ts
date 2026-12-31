import { createKit, mockModel } from '@lyen/core';
import type { Logger } from '@lyen/core';
import type { Browser } from 'playwright-core';
import { describe, expectTypeOf, test, vi } from 'vitest';
import { browserTools, createBrowser, secretTool, uploadTool } from '#src/index';
import type { Action, Pages, Picture, Session, TabInfo, View } from '#src/index';

type Deps = { web: Pages; user: { readonly id: string }; vault: { read(name: string): string } };

declare const log: Logger;
declare const browser: Browser;
declare const web: Pages;
declare const session: Session;

const kit = createKit<Deps>();
type Vaulted = { readonly deps: Pick<Deps, 'vault'> };

const setup = {
  id: 'web',
  name: 'Web',
  needs: ['web', 'user'],
  open: ({ deps }: { readonly deps: Pick<Deps, 'web' | 'user'> }) => deps.web.within(deps.user.id),
  approve: true,
} as const;
const about = { id: 'web', name: 'Web', description: 'Pages' };
const tools = browserTools(kit, { ...setup, description: 'A shop' });
const basics = { id: 'a', name: 'A', description: 'A', instructions: 'A' };
const chat = kit.agent({ ...basics, model: mockModel([]), tools: { ...tools } });

describe('browser types', () => {
  test('a browser of Playwright is taken, however it is started', () => {
    expectTypeOf(createBrowser({ ...about, browser, hosts: ['*'], log })).toEqualTypeOf<Pages>();
    expectTypeOf(
      createBrowser({ ...about, browser: async () => browser, hosts: ['*'], log }),
    ).toEqualTypeOf<Pages>();
    // @ts-expect-error this is not a browser
    expectTypeOf(createBrowser({ ...about, browser: {}, hosts: ['*'], log })).not.toBeAny();
    // @ts-expect-error the hosts are missing
    expectTypeOf(createBrowser({ ...about, browser, log })).not.toBeAny();
    // @ts-expect-error the logger is missing
    expectTypeOf(createBrowser({ ...about, browser, hosts: ['*'] })).not.toBeAny();
  });

  test('actions need what they work on', () => {
    expectTypeOf(session.act('a', { type: 'back' })).resolves.toEqualTypeOf<View>();
    expectTypeOf(session.picture('a')).resolves.toEqualTypeOf<Picture>();
    expectTypeOf(session.tabs()).resolves.toEqualTypeOf<readonly TabInfo[]>();
    expectTypeOf<{ type: 'click'; ref: string; element: string }>().toExtend<Action>();
    expectTypeOf<{ type: 'click'; ref: string }>().not.toExtend<Action>();
  });

  test('the tools and the agent need what opens the session', () => {
    expectTypeOf(tools.click.needs).toEqualTypeOf<readonly ('web' | 'user')[]>();
    expectTypeOf(chat.needs).toEqualTypeOf<readonly ('web' | 'user')[]>();

    const app = kit.start({ agents: { chat }, deps: { web }, context: ['user'], log });

    expectTypeOf(app.run('chat', 'Hi', { context: { user: { id: 'a' } } })).resolves.toHaveProperty(
      'text',
    );
    // @ts-expect-error the run does not say whose pages it uses
    expectTypeOf(app.run('chat', 'Hi')).not.toBeAny();
    // @ts-expect-error there is no browser
    expectTypeOf(kit.start({ agents: { chat }, deps: {}, context: ['user'], log })).not.toBeAny();
  });

  test('the app has to say what a person must approve', () => {
    const { approve: _approve, ...rest } = setup;

    // @ts-expect-error `approve` is missing
    expectTypeOf(browserTools(kit, { ...rest, description: 'A shop' })).not.toBeAny();

    browserTools(kit, {
      ...rest,
      description: 'A shop',
      approve: ({ action, sends, deps }) => {
        expectTypeOf(action).toExtend<string>();
        expectTypeOf(deps).toEqualTypeOf<Pick<Deps, 'web' | 'user'>>();

        return sends;
      },
    });
  });

  test('secrets and files see only the dependencies that are named', () => {
    const { shop } = {
      shop: {
        description: 'Its password',
        hosts: ['shop.example'],
        value: ({ deps }: Vaulted): string => deps.vault.read('shop'),
      },
    };

    // @ts-expect-error `vault` is not in `needs`
    expectTypeOf(secretTool(kit, { ...setup, secrets: { shop } })).not.toBeAny();
    expectTypeOf(
      secretTool(kit, { ...setup, needs: ['web', 'user', 'vault'], secrets: { shop } }).needs,
    ).toEqualTypeOf<readonly ('web' | 'user' | 'vault')[]>();

    const file = { description: 'A file', read: vi.fn<() => { name: string; media: string }>() };

    // @ts-expect-error the file has no data and no hosts
    expectTypeOf(uploadTool(kit, { ...setup, files: { file } })).not.toBeAny();
  });
});

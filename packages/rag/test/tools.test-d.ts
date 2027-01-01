import { createKit, mockModel } from '@lyen/core';
import type { Logger } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { knowledgeTools } from '#src/index';
import type { Found, KnowledgeBase } from '#src/index';

type Session = { readonly team: string; readonly user: string };
type Deps = { base: KnowledgeBase<'team'>; session: Session; db: { readonly url: string } };

declare const log: Logger;
declare const base: KnowledgeBase<'team'>;

const kit = createKit<Deps>();
const about = { id: 'lessons', name: 'Lessons', description: 'What was learned' };
const tools = knowledgeTools(kit, {
  ...about,
  needs: ['base', 'session'],
  open: ({ deps }) => deps.base.within({ team: deps.session.team }),
});
const basics = { id: 'chat', name: 'chat', description: 'chat', instructions: 'chat' };
const chat = kit.agent({ ...basics, model: mockModel([]), tools: { ...tools } });

describe('knowledge tools types', () => {
  test('need what opens the scope', () => {
    expectTypeOf(tools.find.needs).toEqualTypeOf<readonly ('base' | 'session')[]>();
    expectTypeOf<(typeof tools.find)['run']>().returns.resolves.toEqualTypeOf<readonly Found[]>();
    expectTypeOf(chat.needs).toEqualTypeOf<readonly ('base' | 'session')[]>();
  });

  test('an app must have the knowledge base and the session', () => {
    const app = kit.start({ agents: { chat }, deps: { base }, context: ['session'], log });
    const context = { session: { team: 'a', user: 'b' } };

    expectTypeOf(app.run('chat', 'Hi', { context })).resolves.toHaveProperty('text');
    // @ts-expect-error the run does not say whose scope it is
    expectTypeOf(app.run('chat', 'Hi')).not.toBeAny();

    const lacking = { agents: { chat }, context: ['session'], log } as const;

    // @ts-expect-error there is no knowledge base
    expectTypeOf(kit.start({ ...lacking, deps: {} })).not.toBeAny();
  });

  test('the function of a kit is enough', () => {
    const { tool } = kit;

    expectTypeOf(
      knowledgeTools(
        { tool },
        { ...about, needs: ['base'], open: ({ deps }) => deps.base.within({ team: 'a' }) },
      ).add.needs,
    ).toEqualTypeOf<readonly 'base'[]>();
  });

  test('only what is in `needs` can be used', () => {
    knowledgeTools(kit, {
      ...about,
      needs: ['base'],
      open: ({ deps }) => {
        // @ts-expect-error the session is not in `needs`
        expectTypeOf(deps.session).not.toBeAny();

        return deps.base.within({ team: 'a' });
      },
    });
    knowledgeTools(kit, {
      ...about,
      // @ts-expect-error there is no such dependency
      needs: ['redis'],
      open: () => base.within({ team: 'a' }),
    });
    knowledgeTools(kit, {
      ...about,
      needs: ['base'],
      // @ts-expect-error the scope lacks the team
      open: ({ deps }) => deps.base.within({}),
    });

    expectTypeOf(base).not.toBeAny();
  });

  test('approval sees what will be written', () => {
    knowledgeTools(kit, {
      ...about,
      needs: ['base', 'session'],
      open: ({ deps }) => deps.base.within({ team: deps.session.team }),
      approve: ({ input, deps }) => {
        expectTypeOf(input.text).toBeString();
        expectTypeOf(input.version).toEqualTypeOf<number | undefined>();

        return deps.session.user !== 'root';
      },
    });

    expectTypeOf(base).not.toBeAny();
  });
});

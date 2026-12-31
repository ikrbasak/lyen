import { createKit, mockModel } from '@lyen/core';
import type { Logger } from '@lyen/core';
import { describe, expectTypeOf, test } from 'vitest';
import { sandboxTools } from '#src/index';
import type { Ran, Sandbox, Sandboxes } from '#src/index';

type Session = { readonly user: string; readonly trusted: boolean };
type Deps = { boxes: Sandboxes; box: Sandbox; session: Session };

declare const log: Logger;
declare const boxes: Sandboxes;

const kit = createKit<Deps>();
const about = { id: 'code', name: 'Code', description: 'A shell' };
const tools = sandboxTools(kit, {
  ...about,
  needs: ['boxes', 'session'],
  open: async ({ deps, signal }) => deps.boxes.open(deps.session.user, { signal }),
});
const basics = { id: 'chat', name: 'chat', description: 'chat', instructions: 'chat' };
const chat = kit.agent({ ...basics, model: mockModel([]), tools: { ...tools } });

describe('sandbox tools types', () => {
  test('need what opens the sandbox', () => {
    expectTypeOf(tools.run.needs).toEqualTypeOf<readonly ('boxes' | 'session')[]>();
    expectTypeOf<(typeof tools.run)['run']>().returns.resolves.toEqualTypeOf<Ran>();
    expectTypeOf(chat.needs).toEqualTypeOf<readonly ('boxes' | 'session')[]>();
  });

  test('an app must have the sandboxes and the session', () => {
    const app = kit.start({ agents: { chat }, deps: { boxes }, context: ['session'], log });
    const context = { session: { user: 'ada', trusted: true } };

    expectTypeOf(app.run('chat', 'Hi', { context })).resolves.toHaveProperty('text');
    // @ts-expect-error the run does not say whose sandbox it is
    expectTypeOf(app.run('chat', 'Hi')).not.toBeAny();

    const lacking = { agents: { chat }, context: ['session'], log } as const;

    // @ts-expect-error there are no sandboxes
    expectTypeOf(kit.start({ ...lacking, deps: {} })).not.toBeAny();
  });

  test('code that calls a tool can leave out what a model can', () => {
    const app = kit.start({ tools, deps: { boxes }, context: ['session'], log });
    const own = { context: { session: { user: 'ada', trusted: true } } };

    expectTypeOf(app.run('read', { path: 'a' }, own)).resolves.toHaveProperty('text');
    expectTypeOf(app.run('run', { program: 'ls' }, own)).resolves.toEqualTypeOf<Ran>();
    expectTypeOf(app.run('list', {}, own)).resolves.toHaveProperty('items');
    expectTypeOf(app.run('search', { name: '*.ts' }, own)).resolves.toHaveProperty('hits');
    expectTypeOf(app.run('edit', { path: 'a', old: 'b', new: 'c' }, own)).resolves.not.toBeAny();
    // @ts-expect-error the path is missing
    expectTypeOf(app.run('read', { line: 1 }, own)).not.toBeAny();
  });

  test('one sandbox or folder is enough, and so is the function of a kit', () => {
    const { tool } = kit;
    const { edit } = sandboxTools(
      { tool },
      { ...about, needs: ['box'], open: ({ deps }) => deps.box },
    );

    expectTypeOf(edit.needs).toEqualTypeOf<readonly 'box'[]>();
  });

  test('only what is in `needs` can be used', () => {
    sandboxTools(kit, {
      ...about,
      needs: ['boxes'],
      open: async ({ deps, run }) => {
        // @ts-expect-error the session is not in `needs`
        expectTypeOf(deps.session).not.toBeAny();

        return deps.boxes.open(run.id);
      },
    });
    sandboxTools(kit, {
      ...about,
      needs: ['boxes'],
      // @ts-expect-error these are many sandboxes and not one
      open: ({ deps }) => deps.boxes,
    });

    expectTypeOf(boxes).not.toBeAny();
  });

  test('approval sees what each tool will do', () => {
    sandboxTools(kit, {
      ...about,
      needs: ['box', 'session'],
      open: ({ deps }) => deps.box,
      approve: {
        run: ({ input, deps }) => {
          expectTypeOf(input.args).toEqualTypeOf<readonly string[]>();

          return !deps.session.trusted;
        },
        write: ({ input }) => input.path.endsWith('.env'),
        edit: true,
      },
    });
    // @ts-expect-error reading does not wait for anyone
    const wrong: Parameters<typeof sandboxTools<Deps, 'box'>>[1]['approve'] = { read: true };

    expectTypeOf(wrong).not.toBeAny();
  });
});

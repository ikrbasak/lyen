import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit, createLibrary, createStore, mockModel } from '#src/index';
import type { SkillVersion } from '#src/index';
import { log } from '#test/log';

type Deps = { db: string; mail: string };

const { tool, agent, start } = createKit<Deps>();
const base = {
  name: 'Tool',
  description: 'Works',
  input: z.string(),
  run: async (): Promise<number> => 1,
};
const find = tool({ ...base, id: 'find', needs: ['db'] });
const send = tool({ ...base, id: 'send', needs: ['mail'] });
const store = createStore();
const own = { id: 'desk', name: 'Desk', description: 'Skills of the desk', store, log };
const about = { id: 'chat', name: 'Chat', description: 'Answers', model: mockModel([]) };

describe('library types', () => {
  test('the agent must declare what the tools of stored skills need', () => {
    const library = createLibrary({ ...own, tools: { find, send } });
    const chat = agent({
      ...about,
      instructions: '',
      needs: ['db', 'mail'],
      extra: async (ctx) => ({ skills: await library.skills(ctx) }),
    });

    expectTypeOf(chat.needs).toEqualTypeOf<readonly ('db' | 'mail')[]>();
    // @ts-expect-error mail is missing
    expectTypeOf(start({ agents: { chat }, deps: { db: '' }, log })).toHaveProperty('run');

    agent({
      ...about,
      instructions: '',
      needs: ['db'],
      // @ts-expect-error a stored skill can use send, which needs mail
      extra: async (ctx) => ({ skills: await library.skills(ctx) }),
    });
  });

  test('a library without tools needs nothing', () => {
    const library = createLibrary(own);
    const chat = agent({
      ...about,
      instructions: '',
      extra: async (ctx) => ({ skills: await library.skills(ctx, { pin: { refunds: 2 } }) }),
    });

    expectTypeOf(chat.needs).toEqualTypeOf<readonly never[]>();
    expectTypeOf(library.read('refunds')).resolves.toEqualTypeOf<SkillVersion>();
  });

  test('stored instructions can be missing, which the agent must handle', () => {
    const library = createLibrary(own);
    agent({
      ...about,
      instructions: async (ctx) => `Be kind. ${String(await library.text(ctx, 'tone'))}`,
    });
    // @ts-expect-error there may be no active version
    agent({ ...about, instructions: async (ctx) => library.text(ctx, 'tone') });

    expectTypeOf(library.save).returns.resolves.toBeNumber();
  });
});

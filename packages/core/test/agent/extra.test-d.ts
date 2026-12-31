import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit, mockModel } from '#src/index';
import type { Extra, Setup, Tool } from '#src/index';
import { log } from '#test/log';

type Deps = { db: string; mail: string; crm: { tools(user: string): Record<string, Free> } };
type Free = Tool<Record<never, never>, never, z.ZodString, number>;

const { tool, agent, skill, start } = createKit<Deps>();
const base = {
  name: 'Tool',
  description: 'Works',
  input: z.string(),
  run: async (): Promise<number> => 1,
};
const find = tool({ ...base, id: 'find', needs: ['db'] });
const send = tool({ ...base, id: 'send', needs: ['mail'] });
const letters = skill({
  id: 'letters',
  name: 'Letters',
  description: 'Writes letters',
  instructions: '',
  tools: { send },
});
const about = {
  id: 'chat',
  name: 'Chat',
  description: 'Answers',
  model: mockModel([]),
  instructions: '',
};

describe('extra types', () => {
  test('what extra tools need is declared by the agent, and start asks for it', () => {
    const chat = agent({
      ...about,
      tools: { find },
      needs: ['mail'],
      extra: ({ deps }) => {
        expectTypeOf(deps).toEqualTypeOf<Pick<Deps, 'mail'>>();

        return { tools: { send }, skills: { letters } };
      },
    });

    expectTypeOf(chat.needs).toEqualTypeOf<readonly ('db' | 'mail')[]>();
    // @ts-expect-error mail is missing
    expectTypeOf(start({ agents: { chat }, deps: { db: '' }, log })).toHaveProperty('run');
  });

  test('a tool or skill that needs more than the agent declares is an error', () => {
    // @ts-expect-error send needs mail
    agent({ ...about, extra: () => ({ tools: { send } }) });
    // @ts-expect-error send needs mail, and db does not help
    agent({ ...about, needs: ['db'], extra: async () => ({ tools: { send } }) });
    // @ts-expect-error a tool of the skill needs mail
    agent({ ...about, needs: ['db'], extra: () => ({ skills: { letters } }) });

    expectTypeOf(agent({ ...about, extra: () => ({}) }).needs).toEqualTypeOf<readonly never[]>();
  });

  test('tools that need nothing can come from a client', () => {
    const chat = agent({
      ...about,
      needs: ['crm'],
      extra: async ({ deps, input, run, step }) => {
        const level = await step(async () => run.id.length);

        expectTypeOf(level).toBeNumber();

        return { tools: deps.crm.tools(String(input.user)) };
      },
    });

    expectTypeOf(chat.needs).toEqualTypeOf<readonly 'crm'[]>();
    expectTypeOf<Parameters<Extra<Deps>>[0]>().toExtend<Setup<Deps>>();
  });
});

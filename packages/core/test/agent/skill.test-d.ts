import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit, mockModel } from '#src/index';

type Deps = { db: string; mail: string; rules: string };

const { tool, agent, skill, start } = createKit<Deps>();
const send = tool({ id: 'send', input: z.string(), needs: ['mail'], run: async () => 1 });
const model = mockModel([]);

describe('skill types', () => {
  test('the needs of a skill and its tools reach start', () => {
    const letters = skill({
      description: '',
      needs: ['rules'],
      instructions: ({ deps }) => deps.rules,
      tools: { send },
    });
    const chat = agent({ id: 'chat', model, instructions: '', skills: { letters } });

    expectTypeOf(chat.needs).toEqualTypeOf<readonly ('mail' | 'rules')[]>();
    expectTypeOf(start({ tools: { chat }, deps: { mail: '', rules: '' } })).toHaveProperty('run');
    // @ts-expect-error mail is missing
    expectTypeOf(start({ tools: { chat }, deps: { rules: '' } })).toHaveProperty('run');
  });

  test('instructions see only what the skill needs', () => {
    // @ts-expect-error db is not in needs
    skill({ description: '', needs: ['rules'], instructions: ({ deps: { db } }) => db });

    expectTypeOf(skill({ description: '', instructions: '' }).needs).toEqualTypeOf<
      readonly never[]
    >();
  });
});

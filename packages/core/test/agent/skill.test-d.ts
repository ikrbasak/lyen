import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit, mockModel } from '#src/index';
import { log } from '#test/log';

type Deps = { db: string; mail: string; rules: string };

const { tool, agent, skill, start } = createKit<Deps>();
const send = tool({
  id: 'send',
  name: 'send',
  description: 'send',
  input: z.string(),
  needs: ['mail'],
  run: async () => 1,
});
const model = mockModel([]);

describe('skill types', () => {
  test('the needs of a skill and its tools reach start', () => {
    const letters = skill({
      id: 'letters',
      name: 'letters',
      description: '',
      needs: ['rules'],
      instructions: ({ deps }) => deps.rules,
      tools: { send },
    });
    const chat = agent({
      id: 'chat',
      name: 'chat',
      description: 'chat',
      model,
      instructions: '',
      skills: { letters },
    });

    expectTypeOf(chat.needs).toEqualTypeOf<readonly ('mail' | 'rules')[]>();
    expectTypeOf(start({ agents: { chat }, deps: { mail: '', rules: '' }, log })).toHaveProperty(
      'run',
    );
    // @ts-expect-error mail is missing
    expectTypeOf(start({ agents: { chat }, deps: { rules: '' }, log })).toHaveProperty('run');
  });

  test('instructions see only what the skill needs', () => {
    skill({
      id: 'a',
      name: 'a',
      description: '',
      needs: ['rules'],
      // @ts-expect-error db is not in needs
      instructions: ({ deps: { db } }) => db,
    });

    expectTypeOf(
      skill({ id: 'a', name: 'a', description: '', instructions: '' }).needs,
    ).toEqualTypeOf<readonly never[]>();
  });
});

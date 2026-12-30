import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createKit, mockModel } from '#src/index';
import type { MockModel } from '#src/index';
import { log } from '#test/log';
import { paused } from '#test/pause';

type Deps = { shop: { refund: (id: string) => string }; rules: string };

const { tool, agent, skill, start } = createKit<Deps>();
const refund = tool({
  id: 'refund',
  name: 'refund',
  description: 'refund',
  input: z.string(),
  needs: ['shop'],
  approve: ({ input }) => input === 'big',
  run: async ({ input, deps }) => deps.shop.refund(input),
});
const refunds = skill({
  id: 'refunds',
  name: 'refunds',
  description: 'How to refund an order',
  needs: ['rules'],
  instructions: ({ deps, input }) =>
    `${deps.rules} for ${JSON.stringify(input.messages[0]?.content)}`,
  tools: { refund },
});
const deps: Deps = { shop: { refund: (id) => `Refunded ${id}` }, rules: 'Be fair' };
const load = [{ name: 'skill', input: { name: 'refunds' } }];

function names(model: MockModel): string[][] {
  return model.requests.map(({ tools }) => tools.map(({ name }) => name));
}

describe('skills', () => {
  test('a skill brings its instructions and tools when it is loaded', async () => {
    const model = mockModel([load, [{ name: 'refund', input: 'a' }], 'Done']);
    const chat = agent({
      id: 'chat',
      name: 'chat',
      description: 'chat',
      model,
      instructions: '',
      skills: { refunds },
    });
    await start({ agents: { chat }, deps, log }).run('chat', 'Hi');

    expect(names(model)).toStrictEqual([['skill'], ['refund', 'skill'], ['refund', 'skill']]);
    expect(model.requests[0]?.tools[0]?.description).toContain('refunds: How to refund an order');
    expect(model.requests[1]?.messages.at(-1)).toMatchObject({
      content: [{ data: { skill: 'refunds', instructions: 'Be fair for "Hi"' }, failed: false }],
    });
    expect(model.requests[2]?.messages.at(-1)).toMatchObject({ content: [{ data: 'Refunded a' }] });
  });

  test('a tool cannot be called before its skill is loaded', async () => {
    const model = mockModel([[{ name: 'refund', input: 'a' }], 'Sorry']);
    const chat = agent({
      id: 'chat',
      name: 'chat',
      description: 'chat',
      model,
      instructions: '',
      skills: { refunds },
    });
    await start({ agents: { chat }, deps, log }).run('chat', 'Hi');

    expect(model.requests[1]?.messages.at(-1)).toMatchObject({
      content: [{ data: 'Load the skill "refunds" before you use "refund"', failed: true }],
    });
  });

  test('a skill stays loaded after a pause and in later turns', async () => {
    const model = mockModel([load, [{ name: 'refund', input: 'big' }], 'Done', 'Again']);
    const chat = agent({
      id: 'chat',
      name: 'chat',
      description: 'chat',
      model,
      instructions: '',
      skills: { refunds },
    });
    const app = start({ agents: { chat }, deps, log });
    const { id } = await paused(app.run('chat', 'Hi'));
    const { messages } = await app.resume('chat', id, true);
    await app.run('chat', { messages: [...messages, { role: 'user', content: 'More' }] });

    expect(names(model).slice(2)).toStrictEqual([
      ['refund', 'skill'],
      ['refund', 'skill'],
    ]);
  });

  test('two different tools cannot share a name', () => {
    const other = tool({
      id: 'other',
      name: 'other',
      description: 'other',
      input: z.string(),
      needs: [],
      run: async () => 1,
    });

    expect(() =>
      agent({
        id: 'chat',
        name: 'chat',
        description: 'chat',
        model: mockModel([]),
        instructions: '',
        tools: { refund: other },
        skills: { refunds },
      }),
    ).toThrow('Agent "chat" has two tools named "refund"');
  });
});

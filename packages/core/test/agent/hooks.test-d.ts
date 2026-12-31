import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit, mockModel } from '#src/index';
import type { Hooks, ToolCall } from '#src/index';
import { log } from '#test/log';

type Deps = { audit: { add(text: string): void }; db: string };

const { tool, agent, start } = createKit<Deps>();
const refund = tool({
  id: 'refund',
  name: 'Refund',
  description: 'Refunds an order',
  input: z.object({ amount: z.number() }),
  needs: ['db'],
  run: async () => 1,
});
const about = {
  id: 'chat',
  name: 'Chat',
  description: 'Answers',
  model: mockModel([]),
  instructions: '',
  tools: { refund },
};

const strict: Hooks<Deps>['before'] = ({ call, is }) =>
  is(refund, call) && call.input.amount > 1 ? { block: 'Too much' } : undefined;

describe('hook types', () => {
  test('hooks see only what the agent itself needs, and start asks for it', () => {
    const chat = agent({
      ...about,
      needs: ['audit'],
      hooks: {
        before: ({ call, deps }) => {
          expectTypeOf(deps).toEqualTypeOf<Pick<Deps, 'audit'>>();
          expectTypeOf(call.input).toBeUnknown();

          return { input: call.input };
        },
        after: ({ deps, result }) => {
          deps.audit.add(String(result.data));

          expectTypeOf(result.failed).toBeBoolean();
        },
      },
    });

    expectTypeOf(chat.needs).toEqualTypeOf<readonly ('audit' | 'db')[]>();
    // @ts-expect-error audit is missing
    expectTypeOf(start({ agents: { chat }, deps: { db: '' }, log })).toHaveProperty('run');
  });

  test('a dependency that is not in needs is an error', () => {
    // @ts-expect-error db is only in the needs of the tool
    agent({ ...about, needs: ['audit'], hooks: { before: ({ deps: { db } }) => db } });

    expectTypeOf<Hooks<Deps>>().toHaveProperty('before');
  });

  test('`is` gives a call the type of a tool', () => {
    agent({ ...about, hooks: { before: strict } });
    // @ts-expect-error nobody knows yet which tool it is
    agent({ ...about, hooks: { before: ({ call }) => ({ input: call.input.amount }) } });

    expectTypeOf<ToolCall>().toHaveProperty('input').toBeUnknown();
    expectTypeOf<ToolCall<{ amount: number }>['input']['amount']>().toBeNumber();
  });

  test('a hook cannot return something else', () => {
    // @ts-expect-error a reason must be a text
    agent({ ...about, hooks: { before: () => ({ block: true }) } });
    // @ts-expect-error only `before` can block
    agent({ ...about, hooks: { after: () => ({ block: 'No' }) } });

    expectTypeOf<Hooks<Deps>>().toHaveProperty('after');
  });
});

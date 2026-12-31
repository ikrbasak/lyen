import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit } from '#src/index';
import { log } from '#test/log';

type Deps = { user: { name: string } };

const { tool, workflow, graph, start } = createKit<Deps>();
const about = { name: 'Test', description: 'Tests', input: z.string() } as const;
const greet = tool({ ...about, id: 'greet', needs: ['user'], run: async () => 5 });
const plain = tool({ ...about, id: 'plain', needs: [], run: async () => 'ok' });
const flow = workflow({ ...about, id: 'flow' }).step(greet);
const net = graph({ ...about, id: 'net' })
  .node('one', plain, { with: () => '' })
  .node('two', plain, { with: () => '' })
  .end(() => true);
const app = start({ workflows: { flow, net }, tools: { plain }, context: ['user'], log });
const context = { user: { name: 'Ada' } };

describe('restart types', () => {
  test('the result has the type of the workflow', () => {
    expectTypeOf(app.restart('flow', 'id', { from: 'greet', context })).toEqualTypeOf<
      Promise<number>
    >();
    expectTypeOf(app.restart('net', 'id', { from: 'one' })).toEqualTypeOf<Promise<boolean>>();
  });

  test('a graph knows its nodes', () => {
    // @ts-expect-error there is no such node
    expectTypeOf(app.restart('net', 'id', { from: 'three' })).not.toBeAny();
  });

  test('the step and the context are required, and a tool has no steps', () => {
    // @ts-expect-error the user is missing
    expectTypeOf(app.restart('flow', 'id', { from: 'greet' })).not.toBeAny();
    // @ts-expect-error the step is missing
    expectTypeOf(app.restart('net', 'id', {})).not.toBeAny();
    // @ts-expect-error a tool has no steps
    expectTypeOf(app.restart('plain', 'id', { from: 'plain' })).not.toBeAny();
  });
});

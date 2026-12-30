import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit } from '#src/index';
import { log } from '#test/log';

type Deps = { db: string; mail: string };

const { tool, graph, start } = createKit<Deps>();
const input = z.object({ id: z.string() });
const user = tool({
  id: 'user',
  name: 'user',
  description: 'user',
  input,
  needs: ['db'],
  run: async () => ({ name: 'Ada', tags: ['a'] }),
});
const send = tool({
  id: 'send',
  name: 'send',
  description: 'send',
  input: z.string(),
  needs: ['mail'],
  run: async () => 1,
});

describe('graph types', () => {
  const base = graph({ id: 'graph', name: 'graph', description: 'graph', input }).node(
    'user',
    user,
    { with: (at) => at.input },
  );

  test('results are typed by node, and needs add up', () => {
    const flow = base.node('send', send, {
      after: ['user'],
      with: ({ results }) => results.user.name,
    });
    const app = start({ tools: { flow }, deps: { db: '', mail: '' }, log });

    expectTypeOf(app.run('flow', { id: '' })).toEqualTypeOf<
      Promise<{ readonly user: { name: string; tags: string[] }; readonly send: number }>
    >();
    // @ts-expect-error mail is missing
    expectTypeOf(start({ tools: { flow }, deps: { db: '' }, log })).toHaveProperty('run');
  });

  test('a node with a condition may have no result', () => {
    const flow = base
      .node('send', send, {
        after: ['user'],
        when: ({ results }) => results.user.name !== '',
        with: ({ results }) => results.user.name,
      })
      .end(({ results }) => results.send);

    const app = start({ workflows: { flow }, deps: { db: '', mail: '' }, log });

    expectTypeOf(app.run('flow', { id: '' })).toEqualTypeOf<Promise<number | undefined>>();
  });

  test('each returns a list', () => {
    const flow = base
      .each('sent', send, { after: ['user'], with: ({ results }) => results.user.tags })
      .end(({ results }) => results.sent);

    const app = start({ workflows: { flow }, deps: { db: '', mail: '' }, log });

    expectTypeOf(app.run('flow', { id: '' })).toEqualTypeOf<Promise<readonly number[]>>();
  });

  test('mistakes do not compile', () => {
    // @ts-expect-error there is no such node to wait for
    expectTypeOf(base.node('send', send, { after: ['nope'], with: () => '' })).toBeObject();
    // @ts-expect-error a result is only there after waiting for it
    expectTypeOf(base.node('a', send, { with: ({ results: { user: at } }) => at })).toBeObject();
    // @ts-expect-error the tool takes a text
    expectTypeOf(base.node('send', send, { with: () => 1 })).toBeObject();
    // @ts-expect-error the name is taken
    expectTypeOf(base.node('user', send, { with: () => '' })).toBeObject();
  });
});

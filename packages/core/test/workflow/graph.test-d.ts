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

  test('there can be any number of nodes', () => {
    const next = { with: (): string => 'x' };
    const flow = graph({ id: 'long', name: 'long', description: 'long', input })
      .node('n0', send, next)
      .node('n1', send, next)
      .node('n2', send, next)
      .node('n3', send, next)
      .node('n4', send, next)
      .node('n5', send, next)
      .node('n6', send, next)
      .node('n7', send, next)
      .node('n8', send, next)
      .node('n9', send, next)
      .node('n10', send, next)
      .node('n11', send, next)
      .node('n12', send, next)
      .node('n13', send, next)
      .node('n14', send, next)
      .node('n15', send, next)
      .node('n16', send, next)
      .node('n17', send, next)
      .node('n18', send, next)
      .node('n19', send, next)
      .node('n20', send, next)
      .node('n21', send, next)
      .node('n22', send, next)
      .node('n23', send, next)
      .node('n24', send, next)
      .node('n25', send, next)
      .node('n26', send, next)
      .node('n27', send, next)
      .node('n28', send, next)
      .node('n29', send, next)
      .node('n30', send, next)
      .node('n31', send, next)
      .node('n32', send, next)
      .node('n33', send, next)
      .node('n34', send, next)
      .node('n35', send, next)
      .node('n36', send, next)
      .node('n37', send, next)
      .node('n38', send, next)
      .node('n39', send, next)
      .node('n40', send, next)
      .node('n41', send, next)
      .node('n42', send, next)
      .node('n43', send, next)
      .node('n44', send, next)
      .node('n45', send, next)
      .node('n46', send, next)
      .node('n47', send, next)
      .node('n48', send, next)
      .node('n49', send, next)
      .node('n50', send, next)
      .node('n51', send, next)
      .node('n52', send, next)
      .node('n53', send, next)
      .node('n54', send, next)
      .node('n55', send, next)
      .node('n56', send, next)
      .node('n57', send, next)
      .node('n58', send, next)
      .node('n59', send, next)
      .node('n60', send, next)
      .node('n61', send, next)
      .node('n62', send, next)
      .node('n63', send, next)
      .node('n64', send, next)
      .node('n65', send, next)
      .node('n66', send, next)
      .node('n67', send, next)
      .node('n68', send, next)
      .node('n69', send, next)
      .node('n70', send, next)
      .node('n71', send, next)
      .node('n72', send, next)
      .node('n73', send, next)
      .node('n74', send, next)
      .node('n75', send, next)
      .node('n76', send, next)
      .node('n77', send, next)
      .node('n78', send, next)
      .node('n79', send, next)
      .node('n80', send, next)
      .node('n81', send, next)
      .node('n82', send, next)
      .node('n83', send, next)
      .node('n84', send, next)
      .node('n85', send, next)
      .node('n86', send, next)
      .node('n87', send, next)
      .node('n88', send, next)
      .node('n89', send, next)
      .node('n90', send, next)
      .node('n91', send, next)
      .node('n92', send, next)
      .node('n93', send, next)
      .node('n94', send, next)
      .node('n95', send, next)
      .node('n96', send, next)
      .node('n97', send, next)
      .node('n98', send, next)
      .node('n99', send, next)
      .node('n100', send, next)
      .node('n101', send, next)
      .node('n102', send, next)
      .node('n103', send, next)
      .node('n104', send, next)
      .node('n105', send, next)
      .node('n106', send, next)
      .node('n107', send, next)
      .node('n108', send, next)
      .node('n109', send, next)
      .node('n110', send, next)
      .node('n111', send, next)
      .node('n112', send, next)
      .node('n113', send, next)
      .node('n114', send, next)
      .node('n115', send, next)
      .node('n116', send, next)
      .node('n117', send, next)
      .node('n118', send, next)
      .node('n119', send, next);

    expectTypeOf(flow.steps).items.extract<'n119' | 'n120'>().toEqualTypeOf<'n119'>();
  });
});

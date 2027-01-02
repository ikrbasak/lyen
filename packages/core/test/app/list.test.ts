import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { NotFoundError, createKit, createStore, mockModel } from '#src/index';
import { log } from '#test/log';
import { paused } from '#test/pause';

type Deps = { db: { name: string }; session: { user: string } };

const { tool, agent, workflow, skill, start } = createKit<Deps>();
const about = { description: 'Tests', input: z.string() };
const find = tool({
  ...about,
  id: 'find-order',
  name: 'Find',
  input: z.object({ order: z.number() }),
  needs: ['db'],
  run: async () => 'x',
});
const sure = tool({
  ...about,
  id: 'sure',
  name: 'Sure',
  needs: [],
  run: async ({ ask }) => ask('Sure?', z.boolean()),
});
const broken = tool({
  ...about,
  id: 'broken',
  name: 'Broken',
  needs: [],
  run: async ({ step }) => {
    await step(async () => 1);
    throw new Error('offline');
  },
});
const mail = skill({
  id: 'mail',
  name: 'Mail',
  description: 'Writes mails',
  instructions: 'Be kind.',
  needs: ['session'],
});
const chat = agent({
  id: 'chat',
  name: 'Chat',
  description: 'Talks',
  model: mockModel([]),
  instructions: 'Help.',
  tools: { find },
  skills: { mail },
});
const flow = workflow({ ...about, id: 'flow', name: 'Flow' })
  .step(sure)
  .map(({ data }) => String(data));
const deps = { db: { name: 'main' } };

describe('what an app tells about itself', () => {
  const app = start({
    agents: { helper: chat },
    workflows: { flow },
    tools: { find },
    deps,
    context: ['session'],
    log,
  });

  test('list names everything that can be run', () => {
    expect(app.list()).toStrictEqual([
      { key: 'helper', kind: 'agent', id: 'chat', name: 'Chat', description: 'Talks' },
      { key: 'flow', kind: 'workflow', id: 'flow', name: 'Flow', description: 'Tests' },
      { key: 'find', kind: 'tool', id: 'find-order', name: 'Find', description: 'Tests' },
    ]);
  });

  test('about tells what an agent takes, needs and is made of', () => {
    const { input, needs, parts, graph } = app.about('helper');

    expect(input).toMatchObject({ type: 'object', required: ['prompt'] });
    expect(needs.toSorted()).toStrictEqual(['db', 'session']);
    expect(parts.map(({ id, kind }) => `${id} ${kind}`).toSorted()).toStrictEqual([
      'find-order tool',
      'mail skill',
    ]);
    expect(graph).toBeUndefined();
  });

  test('about has the input of a tool as JSON Schema, and the graph of a workflow', () => {
    expect(app.about('find').input).toMatchObject({ properties: { order: { type: 'number' } } });
    expect(app.about('flow').graph?.nodes.map(({ label }) => label)).toContain('Sure');
  });

  test('parts however deep are listed once, with what they are made of', () => {
    const outer = workflow({ ...about, id: 'outer', name: 'Outer' })
      .step(flow)
      .step(sure);
    const { parts } = start({ workflows: { outer }, log }).about('outer');

    expect(parts.map(({ id, parts: own }) => [id, own])).toStrictEqual([
      ['flow', ['sure']],
      ['sure', []],
    ]);
  });

  test('what it returns can be sent as JSON', () => {
    const all = app.list().map(({ key }) => app.about(key));

    expect(all).toStrictEqual(z.json().parse(all));
  });

  test('a name that does not exist is an error', () => {
    expect(() => app.about('nothing')).toThrow(NotFoundError);
    expect(() => app.about('constructor')).toThrow(NotFoundError);
  });

  test('saved runs are filtered by name and status, and read in pages', async () => {
    const saving = start({ tools: { sure, broken }, log, store: createStore() });
    await paused(saving.run('sure', 'a', { id: '1' }));
    await saving.run('broken', 'a', { id: '2' }).catch(() => 'failed');
    await paused(saving.run('sure', 'a', { id: '3' }));
    await saving.queue('sure', 'a', { id: '4' });
    async function ids(filter?: Parameters<typeof saving.runs>[0]): Promise<readonly string[]> {
      const list = await saving.runs(filter);
      return list.map(({ id }) => id);
    }

    await expect(ids()).resolves.toStrictEqual(['1', '2', '3', '4']);
    await expect(ids({ name: 'broken' })).resolves.toStrictEqual(['2']);
    await expect(ids({ status: 'paused' })).resolves.toStrictEqual(['1', '3']);
    await expect(ids({ status: ['queued', 'failed'] })).resolves.toStrictEqual(['2', '4']);
    await expect(ids({ name: 'sure', status: 'paused', first: 1 })).resolves.toStrictEqual(['1']);
    await expect(
      ids({ name: 'sure', status: 'paused', first: 1, after: '1' }),
    ).resolves.toStrictEqual(['3']);
    await expect(ids({ after: '4' })).resolves.toStrictEqual([]);
    await expect(ids({ first: 0 })).resolves.toStrictEqual([]);
  });
});

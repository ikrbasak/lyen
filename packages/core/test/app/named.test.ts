import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { NotFoundError, ValidationError, createKit, mockModel } from '#src/index';
import { log } from '#test/log';
import { paused } from '#test/pause';

type Deps = { session: { user: string } };

const { tool, agent, workflow, start } = createKit<Deps>();
const about = { description: 'Tests', input: z.object({ id: z.number() }) };

const whose = tool({
  ...about,
  id: 'whose',
  name: 'Whose',
  needs: ['session'],
  run: async ({ input, deps }) => `${deps.session.user} ${input.id}`,
});
const sure = tool({
  ...about,
  id: 'sure',
  name: 'Sure',
  needs: [],
  run: async ({ ask }) => ask('Sure?', z.string()),
});
const broken = tool({
  ...about,
  id: 'broken',
  name: 'Broken',
  needs: [],
  run: async () => {
    throw new Error('offline');
  },
});
const flow = workflow({ ...about, id: 'flow', name: 'Flow' })
  .map(({ data }) => ({ id: data.id + 1 }))
  .step(broken);
const input: unknown = { id: 7 };

describe('running by a name from outside', () => {
  test('works for everything in the app, with the context of the run', async () => {
    const chat = agent({
      id: 'chat',
      name: 'Chat',
      description: 'Talks',
      instructions: 'Help.',
      model: mockModel(['Hello there']),
    });
    const app = start({ agents: { chat }, tools: { whose }, context: ['session'], log });
    const context = { session: { user: 'ada' } };
    const stream = app.named('chat').stream('Hi', { context });
    const text = await Array.fromAsync(stream.text());

    expect(text.join('')).toBe('Hello there');
    await expect(app.named('whose').run(input, { context })).resolves.toBe('ada 7');
  });

  test('pauses, answers, queues and looks like the methods of the app', async () => {
    const app = start({ tools: { sure }, log });
    const named = app.named('sure');
    const { id } = await paused(named.run(input));

    await expect(named.peek(id)).resolves.toMatchObject({ status: 'paused', question: 'Sure?' });
    await expect(named.resume(id, 'yes')).resolves.toBe('yes');

    const queued = await named.queue(input);
    const worker = app.work({ poll: 5 });

    await expect(named.result(queued)).rejects.toThrow('waiting');

    await app.answer(queued, 'no');

    await expect(named.follow(queued).result).resolves.toBe('no');

    await worker.stop();
  });

  test('goes on and goes back in a workflow', async () => {
    const app = start({ workflows: { flow }, log });
    const named = app.named('flow');

    await expect(named.run(input, { id: '1' })).rejects.toThrow('offline');
    await expect(named.continue('1')).rejects.toThrow('offline');
    await expect(named.restart('1', { from: 'broken' })).rejects.toThrow('offline');
    await expect(named.restart('1', { from: 'nothing' })).rejects.toThrow('nothing');
  });

  test('checks the name and the input', async () => {
    const app = start({ tools: { sure }, log });

    expect(() => app.named('nothing')).toThrow(NotFoundError);
    expect(() => app.named('constructor')).toThrow(NotFoundError);
    await expect(app.named('sure').run({ id: '7' })).rejects.toThrow(ValidationError);
    await expect(app.named('sure').queue({ id: '7' })).rejects.toThrow(ValidationError);
  });
});

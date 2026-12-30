import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { DeclinedError, createKit, mockModel } from '#src/index';
import { log } from '#test/log';
import { paused } from '#test/pause';

type Deps = { session: { name: string; limit: number } };

const { tool, agent, start } = createKit<Deps>();
const ada = { context: { session: { name: 'Ada', limit: 100 } } };
const root = { context: { session: { name: 'Root', limit: 1000 } } };

describe('context', () => {
  test('instructions, plan and tools see the run and its context', async () => {
    const model = mockModel([[{ name: 'who', input: 'x' }], 'ok']);
    const seen: unknown[] = [];
    const who = tool({
      id: 'who',
      name: 'who',
      description: 'who',
      input: z.string(),
      needs: ['session'],
      run: async ({ deps, run }) => {
        seen.push(deps.session.name, run.id, run.path);
      },
    });
    const chat = agent({
      id: 'chat',
      name: 'chat',
      description: 'chat',
      model,
      needs: ['session'],
      instructions: ({ deps, input, run }) =>
        `${deps.session.name} says ${JSON.stringify(input.messages[0]?.content)} in ${run.path.join(',')}`,
      tools: { who },
      plan: ({ steps, deps }) => {
        seen.push(`${steps} ${deps.session.name}`);
        return {};
      },
    });
    const app = start({ agents: { chat }, context: ['session'], log });
    const stream = app.stream('chat', 'Hi', ada);
    await stream.result;

    expect(model.requests[0]?.messages[0]?.content).toBe('Ada says "Hi" in chat');
    expect(seen).toStrictEqual(['0 Ada', 'Ada', stream.id, ['chat', 'who'], '1 Ada']);
  });

  test('approval can depend on the input and the context', async () => {
    const refund = tool({
      id: 'refund',
      name: 'refund',
      description: 'refund',
      input: z.number(),
      needs: ['session'],
      approve: ({ input, deps }) => input > deps.session.limit,
      run: async ({ input, ask }) => {
        const sure = await ask('Sure?', z.boolean());
        return `${input} ${sure}`;
      },
    });
    const app = start({ tools: { refund }, context: ['session'], log });
    const small = await paused(app.run('refund', 5, ada));
    const big = await paused(app.run('refund', 500, ada));
    const admin = await paused(app.run('refund', 500, root));

    expect([small.question, admin.question]).toStrictEqual(['Sure?', 'Sure?']);
    expect(big.question).toMatchObject({ type: 'approval', input: 500 });
    // An answer to the tool's own question is never taken for an approval.
    await expect(app.resume('refund', small.id, false, ada)).resolves.toBe('5 false');
  });

  test('declining stops the run, and approving runs it once', async () => {
    let count = 0;
    const wipe = tool({
      id: 'wipe',
      name: 'wipe',
      description: 'wipe',
      input: z.string(),
      needs: [],
      approve: true,
      run: async ({ ask }) => {
        const sure = await ask('Sure?', z.boolean());
        count += 1;
        return { sure };
      },
    });
    const app = start({ tools: { wipe }, log });
    const no = await paused(app.run('wipe', ''));
    const yes = await paused(app.run('wipe', ''));

    await expect(app.resume('wipe', no.id, false)).rejects.toThrow(DeclinedError);

    const next = await paused(app.resume('wipe', yes.id, true));

    expect(next.question).toBe('Sure?');
    await expect(app.resume('wipe', next.id, false)).resolves.toStrictEqual({ sure: false });
    expect(count).toBe(1);
  });

  test('a workflow can ask for approval and read its run', async () => {
    const { workflow } = createKit<Deps>();
    const flow = workflow({
      id: 'flow',
      name: 'flow',
      description: 'flow',
      input: z.number(),
      approve: ({ input }) => input > 1,
    }).map(({ data, run }) => `${data} ${run.path.join(',')}`);
    const app = start({ workflows: { flow }, log });
    const { id } = await paused(app.run('flow', 2));

    await expect(app.run('flow', 1)).resolves.toBe('1 flow');
    await expect(app.resume('flow', id, true)).resolves.toBe('2 flow');
  });
});

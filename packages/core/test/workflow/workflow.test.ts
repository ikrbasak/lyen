import { setTimeout } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createKit, createStore, mermaid } from '#src/index';
import { log } from '#test/log';
import { paused } from '#test/pause';

type Deps = { work: (value: number) => Promise<number> };

const { tool, workflow, start } = createKit<Deps>();
const input = z.number();
const work = tool({
  id: 'work',
  name: 'work',
  description: 'work',
  input,
  needs: ['work'],
  run: async (ctx) => ctx.deps.work(ctx.input),
});
const double = tool({
  id: 'double',
  name: 'double',
  description: 'double',
  input,
  needs: [],
  run: async (ctx) => ctx.input * 2,
});
const negate = tool({
  id: 'negate',
  name: 'negate',
  description: 'negate',
  input,
  needs: [],
  run: async (ctx) => -ctx.input,
});
function pick(big: boolean): 'negate' | 'double' {
  return big ? 'negate' : 'double';
}

const confirm = tool({
  id: 'confirm',
  name: 'confirm',
  description: 'confirm',
  input,
  needs: [],
  run: async (ctx) => ctx.ask(`Add to ${ctx.input}?`, z.number()),
});

describe('workflow', () => {
  test('runs its stages in order', async () => {
    const flow = workflow({ id: 'flow', name: 'flow', description: 'flow', input })
      .step(double)
      .parallel({ double, negate })
      .map((at) => at.data.double + at.data.negate + at.input)
      .branch(({ data }) => pick(data > 5), { double, negate })
      .loop(double, ({ count }) => count === 3)
      .sleep(1);
    const app = start({ workflows: { flow }, log });

    await expect(app.run('flow', 3)).resolves.toBe(-72);
    await expect(app.run('flow', 1)).resolves.toBe(48);
  });

  test('each keeps the order and the limit', async () => {
    let now = 0;
    let most = 0;
    const slow = vi.fn<Deps['work']>(async (value) => {
      now += 1;
      most = Math.max(most, now);
      await setTimeout(10 - value);
      now -= 1;
      return value * 10;
    });
    const flow = workflow({
      id: 'flow',
      name: 'flow',
      description: 'flow',
      input: z.array(input),
    }).each(work, { limit: 2 });
    const app = start({ workflows: { flow }, deps: { work: slow }, log });

    await expect(app.run('flow', [1, 2, 3, 4, 5])).resolves.toStrictEqual([10, 20, 30, 40, 50]);
    expect(most).toBe(2);
  });

  test('ask pauses between stages, and finished stages do not repeat', async () => {
    const once = vi.fn<Deps['work']>(async (value) => value + 1);
    const flow = workflow({ id: 'flow', name: 'flow', description: 'flow', input })
      .step(work)
      .ask(({ data }) => `Is ${data} fine?`, z.boolean())
      .map(({ data }) => data);
    const opts = { log, workflows: { flow }, deps: { work: once }, store: createStore() };
    const { id, question } = await paused(start(opts).run('flow', 1));

    expect(question).toBe('Is 2 fine?');
    await expect(start(opts).resume('flow', id, true)).resolves.toStrictEqual({
      data: 2,
      answer: true,
    });
    expect(once).toHaveBeenCalledTimes(1);
  });

  test('two parallel tools can both wait for an answer', async () => {
    const once = vi.fn<Deps['work']>(async (value) => value);
    const flow = workflow({ id: 'flow', name: 'flow', description: 'flow', input }).parallel({
      first: confirm,
      second: confirm,
      work,
    });
    const app = start({ workflows: { flow }, deps: { work: once }, log });
    const { id } = await paused(app.run('flow', 1));
    await paused(app.resume('flow', id, 10));

    await expect(app.resume('flow', id, 20)).resolves.toStrictEqual({
      first: 10,
      second: 20,
      work: 1,
    });
    expect(once).toHaveBeenCalledTimes(1);
  });

  test('pauses inside a nested workflow, a loop and a list', async () => {
    const inner = workflow({ id: 'inner', name: 'inner', description: 'inner', input }).loop(
      confirm,
      ({ data }) => data > 100,
    );
    const flow = workflow({
      id: 'flow',
      name: 'flow',
      description: 'flow',
      input: z.array(input),
    }).each(inner, { limit: 1 });
    const app = start({ workflows: { flow }, log });
    const { id } = await paused(app.run('flow', [1, 2]));
    const second = await paused(app.resume('flow', id, 5));
    const third = await paused(app.resume('flow', id, 101));

    expect(second.question).toBe('Add to 5?');
    expect(third.question).toBe('Add to 2?');
    await expect(app.resume('flow', id, 102)).resolves.toStrictEqual([101, 102]);
  });

  test('one failure stops the tools beside it', async () => {
    const stopped = vi.fn<() => void>();
    const wait = tool({
      id: 'wait',
      name: 'wait',
      description: 'wait',
      input,
      needs: [],
      run: async ({ signal, sleep }) => {
        signal.addEventListener('abort', stopped);
        await sleep(5000);
      },
    });
    const flow = workflow({ id: 'flow', name: 'flow', description: 'flow', input }).parallel({
      wait,
      work,
    });
    const bad = vi.fn<Deps['work']>().mockRejectedValue(new Error('broken'));

    await expect(
      start({ workflows: { flow }, deps: { work: bad }, log }).run('flow', 1),
    ).rejects.toThrow('broken');
    expect(stopped).toHaveBeenCalledTimes(1);
  });

  test('draws itself', () => {
    const flow = workflow({ id: 'flow', name: 'flow', description: 'flow', input })
      .step(double)
      .branch(() => 'double', { double, negate });

    expect(mermaid(flow.graph)).toBe(
      [
        'flowchart TD',
        '  n_start["start"]',
        '  n_s0["double"]',
        '  n_s1{"choose"}',
        '  n_s1_double["double"]',
        '  n_s1_negate["negate"]',
        '  n_end["end"]',
        '  n_start --> n_s0',
        '  n_s0 --> n_s1',
        '  n_s1 -->|"double"| n_s1_double',
        '  n_s1 -->|"negate"| n_s1_negate',
        '  n_s1_double --> n_end',
        '  n_s1_negate --> n_end',
      ].join('\n'),
    );
  });

  test('exit ends the workflow early, and only that one', async () => {
    const hook = vi.fn<Deps['work']>(async (value) => value + 1);
    const inner = workflow({ id: 'inner', name: 'inner', description: 'inner', input })
      .step(double)
      .exit(
        ({ data }) => data > 10,
        ({ data, input: first }) => `${first} is too big: ${data}`,
      )
      .step(work);
    const outer = workflow({ id: 'outer', name: 'outer', description: 'outer', input })
      .step(inner)
      .map(({ data }) => ({ data }));
    const app = start({ workflows: { outer }, deps: { work: hook }, log });

    await expect(app.run('outer', 1)).resolves.toStrictEqual({ data: 3 });
    expect(hook).toHaveBeenCalledTimes(1);

    await expect(app.run('outer', 6)).resolves.toStrictEqual({ data: '6 is too big: 12' });
    expect(hook).toHaveBeenCalledTimes(1);
  });

  test('exit without a second function returns the data', async () => {
    const flow = workflow({ id: 'flow', name: 'flow', description: 'flow', input })
      .exit(async ({ data }) => data === 0)
      .step(double);
    const app = start({ workflows: { flow }, log });

    await expect(app.run('flow', 0)).resolves.toBe(0);
    await expect(app.run('flow', 2)).resolves.toBe(4);
  });

  test('exit is drawn with an arrow to the end', () => {
    const flow = workflow({ id: 'flow', name: 'flow', description: 'flow', input })
      .exit(({ data }) => data === 0)
      .step(double);

    expect(mermaid(flow.graph)).toBe(
      [
        'flowchart TD',
        '  n_start["start"]',
        '  n_s0{"exit"}',
        '  n_s1["double"]',
        '  n_end["end"]',
        '  n_start --> n_s0',
        '  n_s0 -->|"yes"| n_end',
        '  n_s0 --> n_s1',
        '  n_s1 --> n_end',
      ].join('\n'),
    );
  });
});

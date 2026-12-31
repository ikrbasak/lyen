import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createKit } from '#src/index';
import type { Finished } from '#src/index';
import { log } from '#test/log';
import { paused } from '#test/pause';

const { tool, workflow, start } = createKit<object>();
const about = { name: 'Test', description: 'Tests', input: z.string(), needs: [] } as const;
const loud = tool({ ...about, id: 'loud', run: async ({ input }) => input.toUpperCase() });
const sure = tool({ ...about, id: 'sure', run: async ({ ask }) => ask('Sure?', z.boolean()) });
const broken = tool({
  ...about,
  id: 'broken',
  run: async () => {
    throw new Error('offline');
  },
});
const flow = workflow({ ...about, id: 'flow' }).step(loud);

describe('watching runs', () => {
  test('hears of runs that were called, streamed and queued', async () => {
    const app = start({ tools: { loud, sure, broken }, log });
    const seen: Finished[] = [];
    app.watch('loud', (run) => seen.push(run));

    await app.run('loud', 'a', { id: 'one' });
    await app.stream('loud', 'b', { id: 'two' }).result;
    await app.queue('loud', 'c', { id: 'three' });
    const worker = app.work({ poll: 5 });
    await vi.waitFor(() => {
      expect(seen).toHaveLength(3);
    });
    await worker.stop();

    expect(seen).toStrictEqual([
      { id: 'one', input: 'a', data: 'A' },
      { id: 'two', input: 'b', data: 'B' },
      { id: 'three', input: 'c', data: 'C' },
    ]);
  });

  test('hears of a run that paused once it has its result', async () => {
    const app = start({ tools: { loud, sure, broken }, log });
    const hear = vi.fn<(run: Finished) => void>();
    app.watch('sure', hear);

    const { id } = await paused(app.run('sure', 'a'));

    expect(hear).not.toHaveBeenCalled();

    await app.resume('sure', id, true);

    expect(hear).toHaveBeenCalledExactlyOnceWith({ id, input: 'a', data: true });
  });

  test('does not hear of failures or calls inside other runs, or after it stopped', async () => {
    const app = start({ workflows: { flow }, tools: { loud, broken }, log });
    const hear = vi.fn<(run: Finished) => void>();
    const stop = app.watch('loud', hear);
    app.watch('broken', hear);

    await app.run('flow', 'a');

    await expect(app.run('broken', 'a')).rejects.toThrow('offline');

    stop();
    await app.run('loud', 'a');

    expect(hear).not.toHaveBeenCalled();
  });

  test('a watcher that fails disturbs neither the run nor the others', async () => {
    const app = start({ tools: { loud, sure, broken }, log });
    const hear = vi.fn<(run: Finished) => void>();
    app.watch('loud', () => {
      throw new Error('broken');
    });
    app.watch('loud', hear);

    await expect(app.run('loud', 'a')).resolves.toBe('A');
    expect(hear).toHaveBeenCalledTimes(1);
  });
});

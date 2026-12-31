import { describe, expect, test, vi } from 'vitest';
import { NotFoundError, mockModel } from '#src/index';
import type { Heard, RunInfo } from '#src/index';
import { begin, boot, context } from '#test/talk/talk';
import type { Process } from '#test/talk/talk';

const opts = { context };

// Waits until the run asks something, other than at a time that is known.
async function asks(app: Process, old?: RunInfo): Promise<RunInfo> {
  return vi.waitFor(
    async () => {
      const runs = await app.runs();
      const run = runs.find(({ status, time }) => status === 'paused' && time !== old?.time);
      if (!run) {
        throw new Error('Nothing is asked');
      }
      return run;
    },
    { timeout: 5000 },
  );
}

// When the run paused, as a listener hears it.
async function pause(stream: AsyncIterable<Heard>): Promise<number | undefined> {
  for await (const item of stream) {
    if (item.type === 'paused') {
      return item.time;
    }
  }
  return undefined;
}

describe('an answer to one question of a run', () => {
  test('is not taken for a later one that looks the same', async () => {
    const call = { name: 'sure', input: 'a' };
    const hook = vi.fn<(input: string) => Promise<string>>(async (input) => input);
    const app = boot(mockModel([[call], [call], 'Done']), { hook });
    begin(app);
    const { run = '' } = await app.say('chat', { prompt: 'Go', thread: 't' }, opts);
    const first = await asks(app);
    await app.answer(run, 'one', { time: first.time });
    const second = await asks(app, first);

    expect(second.question).toStrictEqual(first.question);
    await expect(app.answer(run, 'old', { time: first.time })).rejects.toThrow(NotFoundError);

    await app.answer(run, 'two', { time: second.time });
    await app.result('chat', run);

    expect(hook.mock.calls.map(([input]) => input)).toStrictEqual(['one', 'two']);
  });

  test('can be bound to the time that a listener hears', async () => {
    const app = boot(mockModel([[{ name: 'sure', input: 'a' }], 'Done']));
    begin(app);
    const { run = '' } = await app.say('chat', { prompt: 'Go', thread: 't' }, opts);
    const { time } = await asks(app);
    const heard = await pause(app.listen('chat', { thread: 't' }));

    expect(heard).toBe(time);

    await app.answer(run, 'yes', { time });

    await expect(app.result('chat', run)).resolves.toMatchObject({ text: 'Done' });
  });
});

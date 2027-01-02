import { TaskState } from '@a2a-js/sdk';
import { StoppedError } from '@lyen/core';
import { describe, expect, test } from 'vitest';
import { RemoteError } from '#src/index';
import { crashed } from '#test/crash';
import { client, office } from '#test/desk';
import { official } from '#test/sdk';
import type { Turn } from '#test/sdk';
import { until } from '#test/until';

const { TASK_STATE_COMPLETED: completed, TASK_STATE_INPUT_REQUIRED: input } = TaskState;
const prompt = 'To Rome';

const plan: Turn = async (said, { write, state }) => {
  write(`${said}: `);
  write('by train', true);
  state(completed);
};

// Asks for the day, and only takes one answer.
function asks(): Turn {
  const turns: Turn[] = [
    async (_said, { state }): Promise<void> => {
      state(input, 'Which day?');
    },
    async (said, { write, state }): Promise<void> => {
      write(`On ${said}`);
      state(completed);
    },
  ];
  return async (said, out) => turns.shift()?.(said, out);
}

describe('a client, used with an agent of the official SDK', () => {
  test('reads what it says about itself', async () => {
    const { url } = await official(plan);

    await expect(client(url).card()).resolves.toStrictEqual({
      name: 'Official',
      description: 'An agent of the official SDK',
      version: '2',
      skills: [],
    });
    await expect(client(url).check()).resolves.toBeUndefined();
  });

  test.each([
    [true, ['SendStreamingMessage']],
    [false, ['SendMessage', 'GetTask']],
  ])('gets a result, with streams: %s', async (streaming, calls) => {
    const agent = await official(plan, streaming);
    const seen: unknown[] = [];
    const result = await client(agent.url).send(prompt, {
      emit: (data) => {
        seen.push(data);
      },
    });

    expect(result).toMatchObject({ text: 'To Rome: by train', task: agent.tasks[0] });
    expect(result.context).toMatch(/./u);
    expect(agent.calls.slice(0, 2)).toStrictEqual(calls);
    expect(seen).toContainEqual({ type: 'a2a', agent: 'travel', state: 'completed' });
  });

  test('passes on words as they come', async () => {
    const gate = Promise.withResolvers<unknown>();
    const { url } = await official(async (_said, { write, state }) => {
      write('One ');
      await gate.promise;
      write('two', true);
      state(completed);
    });
    const seen: unknown[] = [];
    const words = { type: 'a2a', agent: 'travel', text: 'One ', append: false };
    const gates = new Map([
      [
        JSON.stringify(words),
        (): void => {
          gate.resolve(true);
        },
      ],
    ]);
    // The agent only goes on once its first words have arrived.
    // The agent only goes on once its first words have arrived.
    function emit(data: unknown): void {
      seen.push(data);
      gates.get(JSON.stringify(data))?.();
    }
    const { text } = await client(url).send(prompt, { emit });

    expect(text).toBe('One two');
    expect(seen).toContainEqual({ type: 'a2a', agent: 'travel', text: 'two', append: true });
  });

  test('pauses the run with a question, and goes on with the answer', async () => {
    const agent = await official(asks());
    const { app, work } = office(client(agent.url));
    work();
    const id = await app.queue('travel', { prompt });
    const paused: unknown = await app.result('travel', id).catch((error: unknown) => error);

    expect(paused).toMatchObject({
      question: {
        type: 'a2a',
        agent: 'travel',
        task: agent.tasks[0],
        state: 'input',
        text: 'Which day?',
      },
    });

    await app.answer(id, 'Monday');

    await expect(app.result('travel', id)).resolves.toMatchObject({ text: 'On Monday' });
    expect(agent.tasks).toHaveLength(1);
  });

  test('asks again for an answer that is none', async () => {
    const agent = await official(asks());
    const { app, work } = office(client(agent.url));
    work();
    const id = await app.queue('travel', { prompt });
    await app.result('travel', id).catch(() => 'paused');
    await app.answer(id, 7);
    const paused: unknown = await app.result('travel', id).catch((error: unknown) => error);
    await app.answer(id, { text: 'Monday' });

    expect(paused).toMatchObject({
      question: { problem: 'Answer with a text, true, false, or { text, data }' },
    });
    await expect(app.result('travel', id)).resolves.toMatchObject({ text: 'On Monday' });
  });

  test('cannot ask without a run', async () => {
    const agent = await official(asks());

    await expect(client(agent.url).send(prompt)).rejects.toThrow(/asks something/u);
    expect(agent.calls.at(-1)).toBe('CancelTask');
  });

  test.each([
    [TaskState.TASK_STATE_FAILED, 'failed'],
    [TaskState.TASK_STATE_REJECTED, 'rejected'],
  ])('rejects if the task ends with %i', async (state, name) => {
    const { url } = await official(async (_said, out) => {
      out.state(state, 'No trains');
    });
    const error: unknown = await client(url)
      .send(prompt)
      .catch((error_: unknown) => error_);

    expect(error).toBeInstanceOf(RemoteError);
    expect(error).toMatchObject({ state: name, isRetryable: false });
    expect(String(error)).toContain('No trains');
  });

  test('cancels the task of the agent when the run is stopped', async () => {
    const begun = Promise.withResolvers<unknown>();
    const agent = await official(async (_said, { canceled }) => {
      begun.resolve(true);
      await canceled;
    });
    const { app, work } = office(client(agent.url));
    work();
    const id = await app.queue('travel', { prompt });
    await begun.promise;
    await app.stop(id);

    await expect(app.result('travel', id)).rejects.toBeInstanceOf(StoppedError);

    await until(() => {
      expect(agent.calls).toContain('CancelTask');
    });
  });

  test('finds the running task again after a crash, and does not cancel it', async () => {
    const gate = Promise.withResolvers<unknown>();
    const begun = Promise.withResolvers<unknown>();
    const agent = await official(async (_said, { write, state }) => {
      write('Rome');
      begun.resolve(true);
      await gate.promise;
      state(completed);
    });
    const travel = client(agent.url);
    const { app, store, work } = office(travel);
    const stop = work();
    const id = await app.queue('travel', { prompt }, { retry: { max: 1 } });
    await begun.promise;
    await until(async () => {
      const list = JSON.stringify(await store.list(''));

      expect(list).toContain(agent.tasks[0]);
    });
    const copy = await crashed(store);
    await stop();
    const other = office(travel, copy);
    other.work();
    await until(() => {
      expect(agent.calls).toContain('SubscribeToTask');
    });
    gate.resolve(true);

    await expect(other.app.result('travel', id)).resolves.toMatchObject({ text: 'Rome' });
    expect(agent.tasks).toHaveLength(1);
    expect(agent.calls).not.toContain('CancelTask');
  });
});

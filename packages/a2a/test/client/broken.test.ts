import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { client } from '#test/desk';
import {
  done,
  event,
  events,
  fails,
  names,
  peer,
  prompt,
  result,
  silent,
  task,
  words,
  working,
} from '#test/strange';

describe('a client whose agent breaks or asks', () => {
  test('ends a stream that is too long, and cancels the task', async () => {
    const artifact = { ...words[0], parts: [{ text: 'x'.repeat(6000) }] };
    const gate = Promise.withResolvers<string>();
    const agent = await peer({
      SendStreamingMessage: () => silent(event({ task: working }), gate.promise),
    });
    const sent = client(agent.url, { max: 5000 }).send(prompt, {
      emit: () => {
        gate.resolve(event({ artifactUpdate: { ...task, taskId: 't', artifact } }));
      },
    });

    await expect(sent).rejects.toMatchObject({ reason: 'invalid' });
    expect(names(agent).at(-1)).toBe('CancelTask');
  });

  test('finds the task again when the connection breaks or says nothing', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const tries = [
      // The time is over only once the agent was asked, however long that takes.
      (): Response => {
        vi.advanceTimersByTime(60_000);
        return silent(event({ task: working }));
      },
      (): Response => events(event({ task: done })),
    ];
    const looks = [new Response(undefined, { status: 502 }), result(working)];
    const agent = await peer({
      SendStreamingMessage: () => events(event({ task: working })),
      SubscribeToTask: () => tries.shift()?.(),
      GetTask: () => looks.shift(),
    });
    const answer = await client(agent.url, { timeout: 60_000 }).send(prompt);

    expect(tries).toHaveLength(0);

    expect(answer).toMatchObject({ text: 'By train' });
    expect(names(agent).filter((name) => name === 'SendStreamingMessage')).toHaveLength(1);
    expect(names(agent)).not.toContain('CancelTask');
  });

  test('looks at the task itself if it missed the beginning', async () => {
    const status = { state: 'TASK_STATE_COMPLETED' };
    const agent = await peer({
      SendStreamingMessage: () => events(event({ statusUpdate: { taskId: 't', status } })),
      GetTask: () => result(done),
    });

    await expect(client(agent.url).send(prompt)).resolves.toMatchObject({ text: 'By train' });
  });

  test('gives up after some failures in a row, but leaves the task alone', async () => {
    const agent = await peer(
      {
        SendMessage: () => result({ task: working }),
        GetTask: () => new Response('', { status: 500 }),
      },
      false,
    );

    await expect(fails(agent.url, { poll: 1 })).resolves.toMatchObject({ reason: 'offline' });
    expect(names(agent).filter((name) => name === 'GetTask')).toHaveLength(5);
    expect(names(agent)).not.toContain('CancelTask');
  });

  test('does not take the old question for a new one', async () => {
    const status = { state: 'TASK_STATE_INPUT_REQUIRED', timestamp: '2026-01-01T00:00:00Z' };
    const asks = { ...task, status };
    const ask = vi.fn<() => Promise<unknown>>().mockResolvedValue(true);
    const replies = [result({ task: asks }), events(event({ task: asks }), event({ task: done }))];
    const agent = await peer({
      SendStreamingMessage: () => replies.shift(),
    });
    await client(agent.url).send(prompt, { ask });

    expect(ask).toHaveBeenCalledTimes(1);
    expect(agent.calls.at(-1)?.params).toMatchObject({
      message: { taskId: 't', contextId: 'c', parts: [{ text: 'yes' }] },
    });
  });

  test('cancels the task if the run is stopped while it answers', async () => {
    const asks = { ...task, status: { state: 'TASK_STATE_INPUT_REQUIRED' } };
    const stop = new AbortController();
    const replies = [
      async (): Promise<Response> => result({ task: asks }),
      async (): Promise<Response> => {
        stop.abort(new Error('Stopped'));
        return Promise.withResolvers<Response>().promise;
      },
    ];
    const agent = await peer({ SendStreamingMessage: async () => replies.shift()?.() });
    const sent = client(agent.url).send(prompt, {
      signal: stop.signal,
      ask: async () => 'Monday',
    });

    await expect(sent).rejects.toThrow('Stopped');
    expect(names(agent).at(-1)).toBe('CancelTask');
  });

  test('looks again once someone has signed in, or cancels', async () => {
    const status = { state: 'TASK_STATE_AUTH_REQUIRED', message: undefined };
    const waits = { ...task, status };
    const agent = await peer({
      SendStreamingMessage: () => events(event({ task: waits })),
      SubscribeToTask: () => events(event({ task: done })),
      CancelTask: () => result({ ...task, status: { state: 'TASK_STATE_CANCELED' } }),
    });
    const travel = client(agent.url);
    const yes = await travel.send(prompt, { ask: async () => true });
    const no: unknown = await travel
      .send(prompt, { ask: async () => false })
      .catch((error: unknown) => error);

    expect(yes).toMatchObject({ text: 'By train' });
    expect(no).toMatchObject({ state: 'canceled' });
    expect(names(agent).at(-1)).toBe('CancelTask');
  });

  test('cancels a task that only got its id after the run was stopped', async () => {
    const [asked, gate] = [Promise.withResolvers<unknown>(), Promise.withResolvers<unknown>()];
    const canceled = Promise.withResolvers<unknown>();
    const agent = await peer({
      SendStreamingMessage: async () => {
        asked.resolve(true);
        await gate.promise;
        return events(event({ task: working }));
      },
      CancelTask: ({ params }) => {
        canceled.resolve(params);
        return result(working);
      },
    });
    const stop = new AbortController();
    const sent = client(agent.url).send(prompt, { signal: stop.signal });
    await asked.promise;
    stop.abort(new Error('Stopped'));

    await expect(sent).rejects.toThrow('Stopped');

    gate.resolve(true);

    await expect(canceled.promise).resolves.toMatchObject({ id: 't' });
  });
});

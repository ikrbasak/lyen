import { TaskState } from '@a2a-js/sdk';
import { mockModel } from '@lyen/core';
import { describe, expect, test } from 'vitest';
import { boot, halting, held } from '#test/app';
import { brief, collect, dial, on, open, request, say, send } from '#test/peer';

const refund = [{ name: 'refund', input: { amount: 20 } }];

describe('a server, used by the official client', () => {
  test('describes itself', async () => {
    const site = boot({ model: mockModel([]) });
    const client = await dial(await open(site), site);
    const card = await client.getAgentCard();

    expect(card).toMatchObject({
      name: 'Desk',
      description: 'Helps customers',
      version: '1.0.0',
      supportedInterfaces: [{ protocolBinding: 'JSONRPC', protocolVersion: '1.0' }],
      capabilities: { streaming: true, pushNotifications: false },
      skills: [{ id: 'desk', name: 'Desk' }],
    });
  });

  test('answers, and remembers the conversation', async () => {
    const model = mockModel(['Hello Ada', 'Ada']);
    const site = boot({ model });
    site.work();
    const client = await dial(await open(site), site);
    const first = await send(client, say('I am Ada'));
    const { contextId } = first;
    const next = await send(client, say('Who am I?', { contextId }));
    const other = model.requests[1]?.messages.map(({ content }) => content);

    expect(brief(first)).toStrictEqual({
      state: 'TASK_STATE_COMPLETED',
      said: '',
      made: 'Hello Ada',
    });
    expect(brief(next)).toMatchObject({ made: 'Ada' });
    expect(next).toMatchObject({ contextId });
    expect(next.id).not.toBe(first.id);
    expect(JSON.stringify(other)).toContain('I am Ada');
  });

  test('streams its text', async () => {
    const gate = Promise.withResolvers<string>();
    const site = boot({ model: halting(mockModel(['One two three']), gate.promise) });
    site.work();
    const client = await dial(await open(site), site);
    // The model only goes on once the caller has its first words.
    const seen = await collect(
      client.sendMessageStream(request(say('Count'))),
      on('artifactUpdate', gate.resolve),
    );
    const task = await client.getTask({ tenant: '', id: seen.task });

    expect(seen.kinds[0]).toBe('task');
    expect(seen.kinds.filter((kind) => kind === 'artifactUpdate').length).toBeGreaterThan(1);
    expect(seen.states.at(0)).toBe('TASK_STATE_WORKING');
    expect(seen.states.at(-1)).toBe('TASK_STATE_COMPLETED');
    expect(seen.made).toBe('One two three');
    expect(brief(task)).toMatchObject({ made: 'One two three' });
    expect(task.history).toHaveLength(1);
  });

  test('asks the caller, and goes on with the answer', async () => {
    const site = boot({ model: mockModel([refund, 'Paid']), server: { ask: true } });
    site.work();
    const client = await dial(await open(site), site);
    const asked = await send(client, say('Pay me back'));
    const { id: taskId, contextId } = asked;
    const done = await collect(
      client.sendMessageStream(request(say('Yes.', { taskId, contextId }))),
    );

    expect(brief(asked)).toStrictEqual({
      state: 'TASK_STATE_INPUT_REQUIRED',
      said: 'Allow "Refund"? Pays money back\n{"amount":20}',
      made: '',
    });
    expect(done).toMatchObject({ task: taskId, made: 'Paid' });
    expect(done.states.at(-1)).toBe('TASK_STATE_COMPLETED');
  });

  test('says only that someone else must approve', async () => {
    const site = boot({ model: mockModel([refund, 'Paid']) });
    site.work();
    const client = await dial(await open(site), site);
    const asked = await send(client, say('Pay me back'));
    const { id: taskId } = asked;

    expect(brief(asked)).toMatchObject({ state: 'TASK_STATE_AUTH_REQUIRED' });
    expect(JSON.stringify(asked)).not.toContain('Refund');
    await expect(send(client, say('yes', { taskId }))).rejects.toThrow(/does not ask/u);

    const begun = Promise.withResolvers<string>();
    const rest = collect(client.resubscribeTask({ tenant: '', id: taskId }), begun.resolve);
    await begun.promise;
    await site.answer(taskId, true);

    await expect(rest).resolves.toMatchObject({ made: 'Paid' });
  });

  test('cancels a task at work', async () => {
    const { hook, begun } = held();
    const site = boot({ model: mockModel([[{ name: 'work', input: 'a' }]]), hook });
    site.work();
    const client = await dial(await open(site), site);
    const stream = collect(client.sendMessageStream(request(say('Work'))));
    await begun;
    const { tasks } = await client.listTasks({
      tenant: '',
      contextId: '',
      status: TaskState.TASK_STATE_UNSPECIFIED,
      pageToken: '',
      statusTimestampAfter: undefined,
    });
    const [id = ''] = tasks.map((task) => task.id);
    const canceled = await client.cancelTask({ tenant: '', id, metadata: undefined });
    const { states } = await stream;

    expect(brief(canceled)).toMatchObject({ state: 'TASK_STATE_CANCELED' });
    expect(states.at(-1)).toBe('TASK_STATE_CANCELED');
    await expect(client.cancelTask({ tenant: '', id, metadata: undefined })).rejects.toThrow(
      /over/u,
    );
  });
});

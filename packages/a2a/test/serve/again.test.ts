import { mockModel } from '@lyen/core';
import { describe, expect, test } from 'vitest';
import { keyof } from '#src/serve/tasks';
import { boot, halting, held } from '#test/app';
import { crashed } from '#test/crash';
import { call, code, dataof, envelope, first, follow, seen, wire } from '#test/raw';

const refund = (amount: number): { name: string; input: unknown }[] => [
  { name: 'refund', input: { amount } },
];
const now = { configuration: { returnImmediately: true } };

describe('messages that come twice, and crashes', () => {
  test('begins one task for a message that comes three times', async () => {
    const model = mockModel(['Once']);
    const site = boot({ model });
    site.work();
    const all = await Promise.all([
      call(site, 'SendMessage', first('a')),
      call(site, 'SendMessage', first('a')),
    ]);
    const late = await call(site, 'SendMessage', first('a'));
    const ids = [...all, late].map((body) => seen(body).id);

    expect(new Set(ids).size).toBe(1);
    expect(seen(late).state).toBe('TASK_STATE_COMPLETED');
    expect(model.requests).toHaveLength(1);
  });

  test('refuses an id that was used for another message', async () => {
    const site = boot({ model: mockModel([]) });
    await call(site, 'SendMessage', { ...first('a'), ...now });
    const other = first('a', { parts: [{ text: 'b' }] });

    await expect(code(site, 'SendMessage', other)).resolves.toBe(-32_602);
  });

  test('never takes an answer that comes twice for the next question', async () => {
    const paid: string[] = [];
    const model = mockModel([refund(1), refund(2), 'Done']);
    const site = boot({
      model,
      server: { ask: true },
      hook: async (input) => {
        paid.push(input);
        return input;
      },
    });
    site.work();
    const asked = seen(await call(site, 'SendMessage', first('a')));
    const yes = first('yes', { taskId: asked.id });
    const next = await call(site, 'SendMessage', yes);
    const same = await call(site, 'SendMessage', yes);

    expect(asked.state).toBe('TASK_STATE_INPUT_REQUIRED');
    expect(JSON.stringify(next)).toContain(String.raw`{\"amount\":2}`);
    expect(same).toStrictEqual(next);
    expect(paid).toStrictEqual(['refund 1']);

    const last = await call(site, 'SendMessage', first('no', { taskId: asked.id }));

    expect(seen(last)).toMatchObject({ id: asked.id, state: 'TASK_STATE_COMPLETED' });
    expect(paid).toStrictEqual(['refund 1']);
  });

  test('only takes a clear answer to an approval', async () => {
    const site = boot({ model: mockModel([refund(1), 'Done']), server: { ask: true } });
    site.work();
    const { id: taskId } = seen(await call(site, 'SendMessage', first('a')));
    const vague = first('Yes, but only if you think so', { taskId });
    const clear = first('b', { taskId, parts: [{ data: { approve: true } }] });

    await expect(code(site, 'SendMessage', vague)).resolves.toBe(-32_602);

    const done = await call(site, 'SendMessage', clear);

    expect(seen(done).state).toBe('TASK_STATE_COMPLETED');
  });

  test('goes on with its tasks in another process', async () => {
    const model = mockModel(['One two', 'One two']);
    const gate = Promise.withResolvers<boolean>();
    const retry = { server: { retry: { max: 1 } } };
    const site = boot({ model: halting(model, gate.promise), ...retry });
    site.work();
    const response = await site.server.fetch(wire(envelope('SendStreamingMessage', first('a'))), {
      caller: 'ada',
    });
    const events = follow(response);
    const begun = await events.next();
    await events.next();
    const store = await crashed(site.store);
    const other = boot({ model, store, ...retry });
    const before = seen(await call(other, 'SendMessage', { ...first('a'), ...now }));
    other.work();
    const after = seen(await call(other, 'SendMessage', first('a')));
    gate.resolve(true);
    await events.return();

    expect(before.id).toBe(seen({ result: begun.value }).id);
    expect(after).toMatchObject({ id: before.id, state: 'TASK_STATE_COMPLETED' });
    expect(JSON.stringify(after.made)).toContain('One two');
  });

  test('cancels a task whose process is gone', async () => {
    const { hook, begun } = held();
    const retry = { server: { retry: { max: 1 } } };
    const site = boot({ model: mockModel([[{ name: 'work', input: 'a' }]]), hook, ...retry });
    site.work();
    const { id } = seen(await call(site, 'SendMessage', { ...first('a'), ...now }));
    await begun;
    const model = mockModel(['Again']);
    const other = boot({ model, store: await crashed(site.store), ...retry });
    const canceled = await call(other, 'CancelTask', { id });
    other.work();
    const next = await call(other, 'SendMessage', first('b'));

    expect(dataof(dataof(canceled).result).status).toMatchObject({ state: 'TASK_STATE_CANCELED' });
    expect(seen(next).state).toBe('TASK_STATE_COMPLETED');
    expect(seen(await call(other, 'GetTask', { id })).state).toBe('TASK_STATE_CANCELED');
    expect(model.requests).toHaveLength(1);
  });

  test('keeps a question over a crash', async () => {
    const model = mockModel([refund(1), 'Paid']);
    const site = boot({ model, server: { ask: true } });
    site.work();
    const asked = await call(site, 'SendMessage', first('a'));
    const store = await crashed(site.store);
    const other = boot({ model, store, server: { ask: true } });
    other.work();
    const { id: taskId } = seen(asked);
    const same = await call(other, 'GetTask', { id: taskId });
    const done = await call(other, 'SendMessage', first('yes', { taskId }));

    expect(seen(same)).toMatchObject({ id: taskId, state: 'TASK_STATE_INPUT_REQUIRED' });
    expect(seen(done).state).toBe('TASK_STATE_COMPLETED');
  });

  test('hands over a task that a crash kept from the workers', async () => {
    const site = boot({ model: mockModel(['Hi']) });
    const { id } = seen(await call(site, 'SendMessage', { ...first('a'), ...now }));
    const store = await crashed(site.store);
    const key = keyof('desk', 'task', 'ada', id);
    // The crash came after the task was saved, and before its run was.
    const { queued, ...rest } = dataof(await store.get(key));
    await store.clear('');
    await store.set(key, rest);
    const other = boot({ model: mockModel(['Hi']), store });
    other.work();

    const lost = await call(other, 'GetTask', { id });
    const done = await call(other, 'SendMessage', first('a'));

    expect({ queued }).toStrictEqual({ queued: true });
    expect(seen(lost).state).toBe('TASK_STATE_SUBMITTED');
    expect(seen(done)).toMatchObject({ id, state: 'TASK_STATE_COMPLETED' });
  });

  test('goes on when the caller is gone', async () => {
    const { hook, begun, open } = held();
    const model = mockModel([[{ name: 'work', input: 'a' }], 'Done']);
    const site = boot({ model, hook });
    site.work();
    const gone = new AbortController();
    const request = new Request(wire(envelope('SendStreamingMessage', first('a'))), {
      signal: gone.signal,
    });
    const events = follow(await site.server.fetch(request, { caller: 'ada' }));
    await events.next();
    await begun;
    gone.abort();
    await events.return();
    open('ok');
    const done = await call(site, 'SendMessage', first('a'));

    expect(seen(done).state).toBe('TASK_STATE_COMPLETED');
    expect(model.requests).toHaveLength(2);
  });
});

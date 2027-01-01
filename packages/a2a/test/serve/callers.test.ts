import { mockModel } from '@lyen/core';
import { describe, expect, test } from 'vitest';
import { part } from '#src/data';
import { boot } from '#test/app';
import { call, code, first, seen } from '#test/raw';

const now = { configuration: { returnImmediately: true } };

describe('what a caller can see', () => {
  test('never shows a task to another caller', async () => {
    const site = boot({ model: mockModel(['Secret']), server: { push: { hosts: ['*'] } } });
    site.work();
    const { id } = seen(await call(site, 'SendMessage', first('a')));
    const all = await Promise.all([
      code(site, 'GetTask', { id }, 'bob'),
      code(site, 'CancelTask', { id }, 'bob'),
      code(site, 'SubscribeToTask', { id }, 'bob'),
      code(site, 'SendMessage', first('b', { taskId: id }), 'bob'),
      code(site, 'ListTaskPushNotificationConfigs', { taskId: id }, 'bob'),
      code(
        site,
        'CreateTaskPushNotificationConfig',
        { taskId: id, url: 'https://bob.example' },
        'bob',
      ),
      // A name that looks like a path of someone else.
      code(site, 'GetTask', { id: `../ada/${id}` }, 'bob'),
      code(site, 'GetTask', { id }, 'ada/'),
    ]);
    const list = await call(site, 'ListTasks', {}, 'bob');

    expect(new Set(all)).toStrictEqual(new Set([-32_001]));
    expect(list).toMatchObject({ result: { tasks: [], totalSize: 0, nextPageToken: '' } });
  });

  test('keeps conversations with the same name apart', async () => {
    const model = mockModel(['Hi Ada', 'Hi Bob']);
    const site = boot({ model });
    site.work();
    const contextId = 'shared';
    const one = await call(site, 'SendMessage', first('I am Ada', { contextId }));
    const two = await call(site, 'SendMessage', first('I am Bob', { contextId }), 'bob');

    expect(seen(one).id).not.toBe(seen(two).id);
    expect(JSON.stringify(model.requests[1]?.messages)).not.toContain('Ada');
  });

  test('gives the same message id of two callers two tasks', async () => {
    const site = boot({ model: mockModel([]) });
    const one = await call(site, 'SendMessage', { ...first('a'), ...now });
    const two = await call(site, 'SendMessage', { ...first('a'), ...now }, 'bob');

    expect(seen(one).id).not.toBe(seen(two).id);
  });

  test('lists tasks page by page, the newest first', async () => {
    const site = boot({ model: mockModel(['1', '2', '3']) });
    site.work();
    const made = [];
    for (const [words, contextId] of [
      ['a', 'same'],
      ['b', 'same'],
      ['c', 'other'],
    ] as const) {
      made.push(seen(await call(site, 'SendMessage', first(words, { contextId }))).id);
    }
    const page = part(await call(site, 'ListTasks', { pageSize: 2 }), 'result');
    const pageToken = page?.nextPageToken;
    const rest = part(await call(site, 'ListTasks', { pageSize: 2, pageToken }), 'result');
    const same = await call(site, 'ListTasks', { contextId: 'same', includeArtifacts: true });
    const none = await call(site, 'ListTasks', { status: 'TASK_STATE_FAILED' });
    const ids = [page?.tasks, rest?.tasks]
      .flat()
      .map((task) => seen({ result: task }))
      .map(({ id }) => id);

    expect(new Set(ids)).toStrictEqual(new Set(made));
    expect(ids).toHaveLength(3);
    expect(page).toMatchObject({ pageSize: 2, totalSize: 3 });
    expect(JSON.stringify(page)).not.toContain('artifacts');
    expect(rest).toMatchObject({ nextPageToken: '' });
    expect(same).toMatchObject({ result: { totalSize: 2 } });
    expect(JSON.stringify(same)).toContain('"text":"2"');
    expect(none).toMatchObject({ result: { totalSize: 0 } });
  });

  test.each([
    [{ pageSize: 0 }],
    [{ pageSize: 101 }],
    [{ pageToken: 'mine' }],
    [{ status: 'done' }],
    [{ statusTimestampAfter: 'yesterday' }],
  ])('refuses to list with %j', async (params) => {
    const site = boot({ model: mockModel([]) });

    await expect(code(site, 'ListTasks', params)).resolves.toBe(-32_602);
  });

  test('forgets old tasks, but none that still waits', async () => {
    const site = boot({ model: mockModel(['Done', [{ name: 'refund', input: { amount: 1 } }]]) });
    site.work();
    const done = seen(await call(site, 'SendMessage', first('a')));
    const waiting = seen(await call(site, 'SendMessage', first('b')));

    await expect(site.server.prune({ age: 60_000 })).resolves.toBe(0);
    await expect(site.server.prune({ age: 0 })).resolves.toBe(1);
    await expect(code(site, 'GetTask', { id: done.id })).resolves.toBe(-32_001);

    const still = await call(site, 'GetTask', { id: waiting.id });

    expect(seen(still).state).toBe('TASK_STATE_AUTH_REQUIRED');
  });
});

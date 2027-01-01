import { mockModel } from '@lyen/core';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import type { Data } from '#src/data';
import { boot } from '#test/app';
import type { Site } from '#test/app';
import { crashed } from '#test/crash';
import { listen } from '#test/host';
import type { Host } from '#test/host';
import { call, code, dataof, first, seen } from '#test/raw';

const now = { returnImmediately: true };
const refund = [{ name: 'refund', input: { amount: 1 } }];

type Told = { readonly headers: Headers; readonly body: Data };

const nobody: Told = { headers: new Headers(), body: {} };

// A caller who wants to be told. It answers with `status`, one after the other.
async function inbox(...status: readonly number[]): Promise<Host & { readonly told: Told[] }> {
  const told: Told[] = [];
  const host = await listen(async (request) => {
    told.push({ headers: request.headers, body: dataof(await request.json()) });
    return new Response(undefined, {
      status: status[told.length - 1] ?? 200,
      headers: { location: 'http://127.0.0.1:1/' },
    });
  });
  return Object.assign(host, { told });
}

function near({ url }: Host): { readonly hosts: string[]; readonly internal: string[] } {
  return { hosts: [], internal: [new URL(url).host] };
}

function tell({ server }: Site): void {
  const { stop } = server.work({ poll: 5 });
  onTestFinished(stop);
}

function wants(url: string, more: Data = {}): Data {
  return { configuration: { ...now, taskPushNotificationConfig: { id: 'one', url, ...more } } };
}

function state({ body }: Told): string {
  return seen({ result: body }).state;
}

describe('notifications', () => {
  test('tells a caller about each change, with its secrets', async () => {
    const box = await inbox();
    const site = boot({
      model: mockModel([refund, 'Paid']),
      server: { push: near(box) },
    });
    const { id } = seen(
      await call(site, 'SendMessage', {
        ...first('a'),
        ...wants(box.url, {
          token: 'mine',
          authentication: { scheme: 'Bearer', credentials: 'key' },
        }),
      }),
    );
    tell(site);
    site.work();
    await vi.waitFor(() => {
      expect(box.told.map((one) => state(one))).toContain('TASK_STATE_AUTH_REQUIRED');
    });
    await site.answer(id, true);
    await vi.waitFor(() => {
      expect(box.told.map((one) => state(one)).at(-1)).toBe('TASK_STATE_COMPLETED');
    });
    const [{ headers, body } = nobody] = box.told.toReversed();

    expect(headers.get('content-type')).toBe('application/a2a+json');
    expect(headers.get('x-a2a-notification-token')).toBe('mine');
    expect(headers.get('authorization')).toBe('Bearer key');
    expect(JSON.stringify(body)).toContain('Paid');

    // Nobody is told about a task that is over, so nothing is kept of it.
    await vi.waitFor(async () => {
      await expect(site.store.list('a2a/desk/push/')).resolves.toStrictEqual([]);
    });
  });

  test('manages who is told, and never shows a secret', async () => {
    const site = boot({ model: mockModel([]), server: { push: { hosts: ['*.partner.example'] } } });
    const { id: taskId } = seen(
      await call(site, 'SendMessage', { ...first('a'), configuration: now }),
    );
    const url = 'https://in.partner.example/hook';
    const made = await call(site, 'CreateTaskPushNotificationConfig', {
      taskId,
      id: 'one',
      url,
      token: 'mine',
      authentication: { scheme: 'Bearer', credentials: 'key' },
    });
    const one = await call(site, 'GetTaskPushNotificationConfig', { taskId, id: 'one' });
    const all = await call(site, 'ListTaskPushNotificationConfigs', { taskId });
    await call(site, 'DeleteTaskPushNotificationConfig', { taskId, id: 'one' });
    const none = await call(site, 'ListTaskPushNotificationConfigs', { taskId });
    const shown = { taskId, id: 'one', url, authentication: { scheme: 'Bearer' } };

    expect(made).toMatchObject({ result: shown });
    expect(one).toStrictEqual(made);
    expect(all).toMatchObject({ result: { configs: [shown] } });
    expect(none).toMatchObject({ result: { configs: [] } });
    expect(JSON.stringify([made, all])).not.toMatch(/mine|key/u);
  });

  test.each([
    ['http://partner.example/'],
    ['https://other.example/'],
    ['https://user:pass@partner.example/'],
    ['https://127.0.0.1/'],
    ['https://[::1]/'],
    ['https://169.254.169.254/latest'],
    ['https://10.0.0.1/'],
    ['file:///etc/passwd'],
    ['here'],
  ])('does not take %s, and begins no task', async (url) => {
    const site = boot({
      model: mockModel([]),
      server: { push: { hosts: ['partner.example', '127.0.0.1', '10.0.0.1', '[::1]'] } },
    });

    await expect(code(site, 'SendMessage', { ...first('a'), ...wants(url) })).resolves.toBe(
      -32_602,
    );
    await expect(site.store.list('')).resolves.toStrictEqual([]);
  });

  test('does not send to a public name that leads to a private address', async () => {
    const box = await inbox();
    const { port } = new URL(box.url);
    const site = boot({
      model: mockModel(['Hi']),
      server: { push: { hosts: [`localhost:${port}`] } },
    });
    await call(site, 'SendMessage', { ...first('a'), ...wants(`https://localhost:${port}/`) });
    tell(site);
    site.work();
    await vi.waitFor(async () => {
      const [entry] = await site.store.list('a2a/desk/push/');

      expect(entry?.value).toMatchObject({ fails: 1 });
    });

    expect(box.told).toStrictEqual([]);
  });

  test('tries again later, also in another process, and follows no redirect', async () => {
    const box = await inbox(302, 503);
    const push = near(box);
    const site = boot({ model: mockModel([]), server: { push } });
    await call(site, 'SendMessage', { ...first('a'), ...wants(box.url) });
    tell(site);
    await vi.waitFor(async () => {
      const [entry] = await site.store.list('a2a/desk/push/');

      expect(entry?.value).toMatchObject({ fails: 1 });
    });
    const store = await crashed(site.store);
    const other = boot({ model: mockModel([]), store, server: { push } });
    tell(other);
    await vi.waitFor(
      () => {
        expect(box.told.length).toBeGreaterThan(1);
      },
      { timeout: 5000 },
    );

    expect(box.told.map((one) => state(one))[1]).toBe('TASK_STATE_SUBMITTED');
  });

  test('refuses all of it, if it is not offered', async () => {
    const site = boot({ model: mockModel([]) });
    const params = { taskId: 'x', id: 'y', url: 'https://partner.example' };
    const names = ['Create', 'Get', 'Delete'].map((name) => `${name}TaskPushNotificationConfig`);
    const all = await Promise.all(names.map(async (name) => code(site, name, params)));

    expect(new Set(all)).toStrictEqual(new Set([-32_003]));
    expect(() => site.server.work()).toThrow(/not supported/u);
  });

  test('takes at most ten for one task', async () => {
    const site = boot({ model: mockModel([]), server: { push: { hosts: ['*'] } } });
    const { id: taskId } = seen(
      await call(site, 'SendMessage', { ...first('a'), configuration: now }),
    );
    const url = 'https://partner.example';
    for (let count = 0; count < 10; count += 1) {
      await call(site, 'CreateTaskPushNotificationConfig', { taskId, url });
    }

    await expect(code(site, 'CreateTaskPushNotificationConfig', { taskId, url })).resolves.toBe(
      -32_602,
    );
  });
});

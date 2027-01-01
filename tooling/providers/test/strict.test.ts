import { describe, expect, onTestFinished, test } from 'vitest';
import { serve } from '#src/index';
import type { Api, Json, Server } from '#src/index';
import { headers, paths, right, wrong } from '#test/cases';
import { chat, hello } from '#test/requests';

type Headers = Readonly<Record<string, string>>;

async function start(api: Api): Promise<Server> {
  const server = await serve(api, [{ say: [{ text: 'Hi' }] }]);
  onTestFinished(server.close);
  return server;
}

async function post(
  server: Server,
  api: Api,
  body: Json,
  more: Headers = headers[api],
): Promise<Response> {
  return fetch(`${server.url}${paths[api]}`, {
    method: 'POST',
    headers: more,
    body: JSON.stringify(body),
  });
}

describe('strictness', () => {
  test.each(wrong)('refuses %s: %s', async (_name, api, body, message) => {
    const server = await start(api);
    const res = await post(server, api, body);

    expect(res.status).toBe(400);
    await expect(res.text()).resolves.toContain('message');
    expect(server.refused).toStrictEqual([expect.stringMatching(message)]);
  });

  test.each(right)('takes a talk with a tool: %s', async (api, body) => {
    const server = await start(api);
    const res = await post(server, api, body);

    await expect(res.text()).resolves.toContain('Hi');

    expect(server.refused).toStrictEqual([]);
    expect(res.status).toBe(200);
  });

  test.each([
    ['openai', {}, 401],
    ['compatible', {}, 401],
    ['anthropic', { 'anthropic-version': '2023-06-01' }, 401],
    ['google', {}, 403],
  ] as const)('refuses a request without a key: %s', async (api, more, status) => {
    const server = await start(api);
    const res = await post(server, api, {}, more);

    expect(res.status).toBe(status);
  });

  test('a refused request does not use up an answer', async () => {
    const server = await start('compatible');
    await post(server, 'compatible', {});
    const res = await post(server, 'compatible', chat([hello]));

    await expect(res.text()).resolves.toContain('Hi');
    expect(server.requests).toHaveLength(2);
  });
});

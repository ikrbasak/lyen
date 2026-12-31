import { describe, expect, test } from 'vitest';
import { desk, offer } from '#test/offer';
import { log } from '#test/set';

async function knock(headers: Record<string, string>, hosts?: string[]): Promise<number> {
  const { server } = offer(desk(), log, hosts ? { hosts } : {});
  const request = new Request('http://localhost/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  const { status } = await server.fetch(request, { context: { user: 'Ada' } });
  return status;
}

describe('the door of a server', () => {
  test('is closed to web pages, unless they are named', async () => {
    await expect(knock({})).resolves.toBe(200);
    await expect(knock({ origin: 'https://evil.test' })).resolves.toBe(403);
    await expect(knock({ origin: 'null' })).resolves.toBe(403);
    await expect(knock({ host: 'a.test', origin: 'https://a.test' }, ['a.test'])).resolves.toBe(
      200,
    );
  });

  test('checks the host if it knows it', async () => {
    await expect(knock({ host: 'evil.test' }, ['a.test'])).resolves.toBe(403);
    await expect(knock({}, ['a.test'])).resolves.toBe(403);
    await expect(knock({ host: 'a.test:8080' }, ['a.test'])).resolves.toBe(200);
  });
});

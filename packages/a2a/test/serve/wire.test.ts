import { mockModel } from '@lyen/core';
import { describe, expect, test } from 'vitest';
import { boot } from '#test/app';
import { recorder } from '#test/log';
import { call, code, envelope, first, seen, wire } from '#test/raw';

const caller = 'ada';
// What JSON-RPC wants as an id, if it is not known.
const nothing: unknown = JSON.parse('null');
const get = envelope('GetTask', { id: 'x' });

describe('what a server takes and refuses', () => {
  test('refuses what is not a request of the protocol', async () => {
    const { server } = boot({ model: mockModel([]) });
    const url = 'http://127.0.0.1/a2a';
    const all = await Promise.all([
      server.fetch(new Request(url), { caller }),
      server.fetch(wire(get, { 'content-type': 'text/plain' }), { caller }),
      server.fetch(wire(get, { 'content-type': 'application/x-www-form-urlencoded' }), { caller }),
    ]);

    expect(all.map(({ status }) => status)).toStrictEqual([405, 415, 415]);
  });

  test.each([
    ['{', -32_700, nothing],
    ['[]', -32_600, nothing],
    ['{"jsonrpc":"2.0","method":"GetTask"}', -32_600, nothing],
    ['{"jsonrpc":"1.0","id":1,"method":"GetTask"}', -32_600, nothing],
    [envelope('tasks/get', { id: 'x' }), -32_601, 1],
    ['{"jsonrpc":"2.0","id":1,"method":"GetTask","params":[]}', -32_602, nothing],
    [envelope('GetTask', {}), -32_602, 1],
    [get, -32_001, 1],
  ])('answers %s with %i', async (body, expected, id) => {
    const { server } = boot({ model: mockModel([]) });
    const response = await server.fetch(wire(body), { caller });
    const answer: unknown = await response.json();

    expect(response.status).toBe(200);
    expect(answer).toMatchObject({ jsonrpc: '2.0', error: { code: expected } });
    expect(answer).toHaveProperty('id', id);
  });

  test.each([
    ['', -32_009],
    ['0.3', -32_009],
    ['2.0', -32_009],
    ['1.0', -32_001],
    ['1.0.1', -32_001],
  ])('takes version "%s" with %i', async (version, expected) => {
    const { server } = boot({ model: mockModel([]) });
    const response = await server.fetch(wire(get, { 'a2a-version': version }), { caller });

    await expect(response.json()).resolves.toMatchObject({ error: { code: expected } });
  });

  test('does not read more than it should', async () => {
    const { server } = boot({ model: mockModel([]), server: { max: 100 } });
    const response = await server.fetch(wire(envelope('GetTask', { id: 'x'.repeat(100) })), {
      caller,
    });

    expect(response.status).toBe(413);
  });

  test.each([
    [{}],
    [first('a', { role: 'ROLE_AGENT' })],
    [first('a', { role: 'user' })],
    [first('a', { messageId: '' })],
    [first('a', { messageId: 'x'.repeat(257) })],
    [first('a', { parts: [] })],
    [first('a', { parts: [{}] })],
    [first('a', { parts: [{ text: 'a', url: 'https://a.example' }] })],
    [first('a', { contextId: 'x'.repeat(257) })],
    [{ ...first('a'), configuration: { historyLength: -1 } }],
  ])('refuses %j as a message', async (params) => {
    const { store, ...site } = boot({ model: mockModel([]) });

    await expect(code({ store, ...site }, 'SendMessage', params)).resolves.toBe(-32_602);
    await expect(store.list('')).resolves.toStrictEqual([]);
  });

  test('takes only the files it was told to', async () => {
    const model = mockModel(['A cat', 'Data']);
    const site = boot({ model });
    site.work();
    const picture = { raw: 'AA-_', mediaType: 'image/png', filename: 'cat.png' };
    const text = { raw: 'AAAA', mediaType: 'text/html' };
    const link = { url: 'http://169.254.169.254/', mediaType: 'image/png' };
    const good = await call(site, 'SendMessage', first('a', { parts: [picture] }));
    await call(site, 'SendMessage', first('d', { parts: [{ data: { order: 7 } }] }));

    expect(seen(good).state).toBe('TASK_STATE_COMPLETED');
    expect(model.requests[0]?.messages.at(-1)).toMatchObject({
      role: 'user',
      content: [{ type: 'file', data: 'AA+/', media: 'image/png', name: 'cat.png' }],
    });
    expect(JSON.stringify(model.requests[1]?.messages)).toContain(String.raw`{\"order\":7}`);
    await expect(code(site, 'SendMessage', first('b', { parts: [text] }))).resolves.toBe(-32_005);
    await expect(code(site, 'SendMessage', first('c', { parts: [link] }))).resolves.toBe(-32_005);
  });

  test('keeps the reason of a failure to itself', async () => {
    const [logs, hook] = [
      recorder(),
      async (): Promise<string> => {
        throw new Error('Password of the database: 123');
      },
    ];
    const turn = [{ name: 'work', input: 'a' }];
    const quiet = boot({ model: mockModel([turn]), hook, log: logs.log });
    const loud = boot({
      model: mockModel([]),
      server: { explain: (error) => `Sorry: ${error}` },
    });
    quiet.work();
    loud.work();
    const body = await call(quiet, 'SendMessage', first('a'));
    const open = await call(loud, 'SendMessage', first('a'));

    expect(seen(body).state).toBe('TASK_STATE_FAILED');
    expect(JSON.stringify(body)).toContain('The agent failed.');
    expect(JSON.stringify(body)).not.toMatch(/Password|mock/u);
    expect(JSON.stringify(open)).toContain('Sorry: ');
  });

  test('needs to know the caller', async () => {
    const { server } = boot({ model: mockModel([]) });

    await expect(server.fetch(wire(get), { caller: '' })).rejects.toThrow(/caller/u);
  });

  test('describes itself to everyone, and says when nothing changed', async () => {
    const { server } = boot({ model: mockModel([]), server: { push: { hosts: ['*'] } } });
    const card = server.describe();
    const again = server.describe(
      new Request('http://127.0.0.1/', {
        headers: { 'if-none-match': String(card.headers.get('etag')) },
      }),
    );

    await expect(card.json()).resolves.toMatchObject({ capabilities: { pushNotifications: true } });
    expect(card.headers.get('content-type')).toBe('application/json');
    expect(again.status).toBe(304);
  });

  test('does not start with an address or a host that is none', () => {
    const model = mockModel([]);

    expect(() => boot({ model, server: { url: 'here' } })).toThrow(/address/u);
    expect(() => boot({ model, server: { push: { hosts: ['a b'] } } })).toThrow(/host/iu);
  });
});

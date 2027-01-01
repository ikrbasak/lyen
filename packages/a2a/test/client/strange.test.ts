import { describe, expect, test } from 'vitest';
import { ConnectionError, RemoteError } from '#src/index';
import { client } from '#test/desk';
import { listen } from '#test/host';
import {
  done,
  event,
  events,
  fails,
  peer,
  prompt,
  refuse,
  result,
  task,
  working,
} from '#test/strange';

async function signin(): Promise<Record<string, string>> {
  return { authorization: 'Bearer key' };
}

describe('a client with a strange agent', () => {
  test('sends its headers and the tenant, and the prompt as text', async () => {
    const agent = await peer({ SendStreamingMessage: () => events(event({ task: done })) });
    const answer = await client(agent.url, { headers: signin }).send(prompt, { context: 'old' });
    const [card, sent] = agent.calls;

    expect(answer).toStrictEqual({
      text: 'By train',
      content: [{ type: 'text', text: 'By train' }],
      context: 'c',
      task: 't',
    });
    expect(card?.headers.get('authorization')).toBe('Bearer key');
    expect(sent?.headers.get('authorization')).toBe('Bearer key');
    expect(sent?.headers.get('a2a-version')).toBe('1.0');
    expect(sent?.params).toMatchObject({
      tenant: 'x',
      message: { role: 'ROLE_USER', contextId: 'old', parts: [{ text: prompt }] },
    });
  });

  test('takes an answer without a task', async () => {
    const message = { messageId: 'm', role: 'ROLE_AGENT', parts: [{ text: 'Hi' }, { data: [1] }] };
    const agent = await peer({ SendStreamingMessage: () => result({ message }) });

    await expect(client(agent.url).send(prompt)).resolves.toMatchObject({ text: 'Hi', data: [1] });
  });

  test('never goes to a place that the card alone names', async () => {
    const other = await peer({ SendStreamingMessage: () => events(event({ task: done })) });
    const agent = await peer({});
    agent.card = { ...agent.card, supportedInterfaces: other.card.supportedInterfaces };
    const error = await fails(agent.url, { headers: { authorization: 'Bearer key' } });

    expect(error).toMatchObject({ reason: 'invalid', isRetryable: false });
    expect(String(error)).not.toContain(other.url);
    expect(other.calls).toStrictEqual([]);
  });

  test('goes to another host that the user allows', async () => {
    const agent = await peer({ SendStreamingMessage: () => events(event({ task: done })) });
    const url = 'https://api.partner.example/rpc';
    const face = { url, protocolBinding: 'JSONRPC', protocolVersion: '1.0' };
    agent.card = { ...agent.card, supportedInterfaces: [face] };
    const travel = client(agent.url, {
      hosts: ['*.partner.example'],
      fetch: async (to, init) => fetch(to.replace('https://api.partner.example', agent.url), init),
    });

    await expect(travel.send(prompt)).resolves.toMatchObject({ text: 'By train' });
  });

  test.each([301, 307])('does not follow a redirect with %i', async (status) => {
    const other = await peer({ SendStreamingMessage: () => events(event({ task: done })) });
    const headers = { location: other.url };
    const agent = await peer({
      SendStreamingMessage: () => new Response(undefined, { status, headers }),
    });
    const moved = await listen(async () => new Response(undefined, { status, headers }));

    await expect(fails(agent.url)).resolves.toMatchObject({ reason: 'invalid' });
    await expect(fails(moved.url)).resolves.toMatchObject({ reason: 'invalid' });
    expect(other.calls).toStrictEqual([]);
  });

  test.each([
    ['only an old version', { protocolVersion: '0.3' }, {}],
    ['only gRPC', { protocolBinding: 'GRPC' }, {}],
    ['an address that is none', { url: 'here' }, {}],
    ['an address with a password', { url: 'http://a:b@127.0.0.1/' }, {}],
    [
      'an extension that is not supported',
      {},
      { extensions: [{ uri: 'https://x.y', required: true }] },
    ],
  ])('refuses a card with %s', async (_name, face, able) => {
    const agent = await peer({});
    const usual = { url: agent.url, protocolBinding: 'JSONRPC', protocolVersion: '1.0' };
    agent.card = { name: 'x', supportedInterfaces: [{ ...usual, ...face }], capabilities: able };

    await expect(fails(agent.url)).resolves.toMatchObject({ reason: 'invalid' });
    await expect(client(agent.url).check()).rejects.toBeInstanceOf(ConnectionError);
  });

  test.each([
    [401, 'unauthorized', false],
    [403, 'unauthorized', false],
    [429, 'offline', true],
    [503, 'offline', true],
  ])('says what status %i means', async (status, reason, isRetryable) => {
    const { url } = await listen(async () => new Response('Secret details', { status }));
    const error = await fails(url);

    expect(error).toBeInstanceOf(ConnectionError);
    expect(error).toMatchObject({ reason, isRetryable });
    expect(String(error)).not.toContain('Secret');
  });

  test('says that nobody is there', async () => {
    await expect(fails('http://127.0.0.1:1')).resolves.toMatchObject({ reason: 'offline' });
  });

  test('gives up on a card that never comes', async () => {
    const { url } = await listen(async () => Promise.withResolvers<Response>().promise);

    await expect(fails(url, { timeout: 30 })).resolves.toMatchObject({ reason: 'timeout' });
  });

  test.each([
    ['no JSON', (): Response => new Response('<html>')],
    ['another protocol', (): Response => Response.json({ result: done })],
    ['no task', (): Response => result({})],
    [
      'a state that is none',
      (): Response => result({ task: { ...task, status: { state: 'done' } } }),
    ],
    [
      'a part that is none',
      (): Response => result({ task: { ...done, artifacts: [{ parts: [{}] }] } }),
    ],
    ['nothing', (): Response => events()],
    [
      'another task',
      (): Response =>
        events(event({ task: working }), event({ statusUpdate: { ...done, taskId: 'z' } })),
    ],
  ])('refuses %s', async (_name, answer) => {
    const agent = await peer({ SendStreamingMessage: answer });

    await expect(fails(agent.url)).resolves.toMatchObject({ reason: 'invalid' });
  });

  test('tells a refusal from a broken connection', async () => {
    const agent = await peer({ SendStreamingMessage: () => refuse(-32_005, 'No pictures') });
    const error = await fails(agent.url);

    expect(error).toBeInstanceOf(RemoteError);
    expect(error).toMatchObject({ code: -32_005, isRetryable: false });
    expect(String(error)).toContain('No pictures');
  });

  test('needs a valid address, id and hosts', () => {
    expect(() => client('file:///etc/passwd')).toThrow(/address/u);
    expect(() => client('https://a.example', { id: 'a b' })).toThrow(/id/u);
    expect(() => client('https://a.example', { hosts: ['*'] })).toThrow(/headers/u);
    expect(client('https://a.example', { hosts: ['b.example'] }).id).toBe('travel');
  });
});

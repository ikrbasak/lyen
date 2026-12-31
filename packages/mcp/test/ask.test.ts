import { SuspendedError, createKit, createStore } from '@lyen/core';
import type { App, Store } from '@lyen/core';
import { McpServer, createMcpHandler, inputRequired } from '@modelcontextprotocol/server';
import type { InputRequiredResult } from '@modelcontextprotocol/server';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { RemoteError } from '#src/index';
import type { Client, RemoteTool } from '#src/index';
import { listen } from '#test/host';
import { failure, log, pick, remote } from '#test/set';
import { modern, older, shop } from '#test/shop';

async function client(
  open: AsyncDisposableStack,
  answer: (request: Request) => Promise<Response>,
): Promise<Client> {
  const { url } = open.use(await listen(answer));
  return open.use(remote(url));
}

async function start(
  from: Client,
  name: string,
  store: Store = createStore(),
): Promise<App<{ call: RemoteTool }>> {
  const call = await pick(from, name);
  return createKit().start({ tools: { call }, store, log });
}

function asking(result: () => InputRequiredResult): (request: Request) => Promise<Response> {
  return createMcpHandler(() => {
    const server = new McpServer({ name: 'odd', version: '1.0.0' });
    server.registerTool('odd', { description: 'Asks' }, async () => result());
    return server;
  }).fetch;
}

const form = z.object({ sure: z.boolean() });

describe('questions of a server', () => {
  test('pause the run, which goes on in another process', async () => {
    await using open = new AsyncDisposableStack();
    const state = shop();
    const store = createStore();
    const answer = modern(state);
    const app = await start(await client(open, answer), 'shop_refund', store);
    const pause = await failure(app.run('call', { order: '7' }, { id: 'one' }));

    expect(pause).toBeInstanceOf(SuspendedError);
    expect(pause).toMatchObject({
      question: {
        type: 'mcp',
        server: 'shop',
        tool: 'refund',
        message: 'Refund 7?',
        form: { properties: { sure: { type: 'boolean' } } },
      },
    });

    const other = await start(await client(open, answer), 'shop_refund', store);

    await expect(other.resume('call', 'one', { action: 'accept' })).rejects.toThrow('Invalid');
    await expect(
      other.resume('call', 'one', { action: 'accept', content: { sure: true } }),
    ).resolves.toMatchObject({ text: 'Refunded, state 7' });
    // Once to get the question, and once with the answer.
    expect(state.calls).toStrictEqual(['refund', 'refund']);
  });

  test('can be declined', async () => {
    await using open = new AsyncDisposableStack();
    const app = await start(await client(open, modern(shop())), 'shop_refund');
    await failure(app.run('call', { order: '7' }, { id: 'one' }));

    await expect(app.resume('call', 'one', { action: 'decline' })).resolves.toMatchObject({
      text: 'Kept',
    });
  });

  test('are an error in a call that cannot pause', async () => {
    await using open = new AsyncDisposableStack();
    const from = await client(open, modern(shop()));

    await expect(from.call('refund', { order: '7' })).rejects.toThrow('which this call cannot do');
  });

  test('are cancelled for a server of an older version', async () => {
    await using open = new AsyncDisposableStack();
    const app = await start(await client(open, older(shop())), 'shop_refund');

    await expect(app.run('call', { order: '7' })).resolves.toMatchObject({ text: 'Kept' });
  });

  test('can only open web pages', async () => {
    await using open = new AsyncDisposableStack();
    const page = { message: 'Sign in', url: 'https://example.com/in' };
    const good = await start(
      await client(
        open,
        asking(() => inputRequired({ inputRequests: { in: inputRequired.elicitUrl(page) } })),
      ),
      'shop_odd',
    );

    await expect(failure(good.run('call', {}))).resolves.toMatchObject({
      question: { type: 'mcp', server: 'shop', tool: 'odd', ...page },
    });

    const bad = await start(
      await client(
        open,
        asking(() =>
          inputRequired({
            inputRequests: { in: inputRequired.elicitUrl({ message: 'x', url: 'file:///etc' }) },
          }),
        ),
      ),
      'shop_odd',
    );

    await expect(bad.run('call', {})).rejects.toBeInstanceOf(RemoteError);
  });

  test('do not go on for ever', async () => {
    await using open = new AsyncDisposableStack();
    const endless = await client(
      open,
      asking(() => inputRequired({ requestState: 'again' })),
    );

    await expect(endless.call('odd', {})).rejects.toThrow('too many questions');

    const ask = inputRequired.elicit({ message: 'x', requestedSchema: form });
    const many = Object.fromEntries(Array.from({ length: 11 }, (_none, at) => [`q${at}`, ask]));
    const crowd = await client(
      open,
      asking(() => inputRequired({ inputRequests: many })),
    );

    await expect(crowd.call('odd', {})).rejects.toThrow('too many questions');
  });
});

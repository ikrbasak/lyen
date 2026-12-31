import { fileURLToPath } from 'node:url';
import { Client as Sdk, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createKit } from '@lyen/core';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { RemoteError, createServer } from '#src/index';
import type { Client } from '#src/index';
import { listen } from '#test/host';
import { desk, offer } from '#test/offer';
import type { Desk } from '#test/offer';
import { failure, log, remote } from '#test/set';

const eras = ['modern', 'older'] as const;
const modes = { modern: 'auto', older: 'legacy' } as const;
type Era = (typeof eras)[number];

async function connect(open: AsyncDisposableStack, sdk: Sdk, url: string): Promise<Sdk> {
  await sdk.connect(new StreamableHTTPClientTransport(new URL(url)));
  open.defer(async () => sdk.close());
  return sdk;
}

async function serve(open: AsyncDisposableStack, state: Desk = desk()): Promise<string> {
  const { server } = offer(state, log);
  const host = open.use(
    await listen(async (request) =>
      server.fetch(request, {
        context: { user: request.headers.get('authorization') ?? 'nobody' },
      }),
    ),
  );
  return host.url;
}

// The client of the SDK, which speaks one version only.
async function speak(open: AsyncDisposableStack, era: Era, url: string): Promise<Sdk> {
  const info = { name: 'test', version: '1.0.0' };
  return connect(open, new Sdk(info, { versionNegotiation: { mode: modes[era] } }), url);
}

async function client(open: AsyncDisposableStack, state?: Desk): Promise<Client> {
  return open.use(remote(await serve(open, state)));
}

describe('a server', () => {
  test.for(eras)('offers the chosen tools to %s clients', async (era) => {
    await using open = new AsyncDisposableStack();
    const sdk = await speak(open, era, await serve(open));
    const { tools } = await sdk.listTools();

    expect(tools.map(({ name }) => name)).toContain('order');
    expect(tools.map(({ name }) => name)).not.toContain('greet');
    expect(tools.find(({ name }) => name === 'order')).toMatchObject({
      title: 'Order',
      description: 'Finds an order',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
      annotations: { readOnlyHint: true },
    });
    await expect(sdk.callTool({ name: 'order', arguments: { id: '7' } })).resolves.toMatchObject({
      structuredContent: { state: 'sent' },
    });
  });

  test('sends only what a model may see', async () => {
    await using open = new AsyncDisposableStack();
    const shop = await client(open);
    const res = await shop.call('order', { id: '7' });

    expect(res.data).toStrictEqual({ state: 'sent' });
    expect(JSON.stringify(res)).not.toContain('hunter2');
  });

  test('sends the pictures and files that a tool shows', async () => {
    await using open = new AsyncDisposableStack();
    const shop = await client(open);
    const res = await shop.call('chart', {});

    expect(res).toStrictEqual({
      text: '{"title":"Sales"}',
      data: { title: 'Sales' },
      content: [
        { type: 'text', text: '{"title":"Sales"}' },
        { type: 'file', media: 'image/png', data: 'aGk=' },
        {
          type: 'file',
          media: 'application/pdf',
          data: 'aGk=',
          name: 'attachment:1/a%20b.pdf',
        },
        { type: 'link', media: 'image/png', uri: 'https://a.example/x.png', name: 'x.png' },
      ],
    });
  });

  test('keeps the context of each request apart', async () => {
    await using open = new AsyncDisposableStack();
    const url = await serve(open);
    const names = ['Ada', 'Bob', 'Cleo'];
    const texts = await Promise.all(
      names.map(async (name) => {
        const shop = open.use(remote(url, { server: { url, headers: { authorization: name } } }));
        const { text } = await shop.call('who', {});
        return text;
      }),
    );

    expect(texts).toStrictEqual(names);
  });

  test('explains a wrong input, and hides every other error', async () => {
    await using open = new AsyncDisposableStack();
    const shop = await client(open);
    const wrong = await failure(shop.call('order', { id: 'x' }));
    const broken = await failure(shop.call('broken', {}));

    expect(wrong).toBeInstanceOf(RemoteError);
    expect(String(wrong)).toContain('id: Not a number');
    expect(String(broken)).toMatch(/The tool failed. Run [\w-]+/u);
    expect(JSON.stringify(broken)).not.toContain('hunter2');
  });

  test('lets an agent take only a prompt', async () => {
    await using open = new AsyncDisposableStack();
    const { server, model } = offer(desk(), log);
    const host = open.use(
      await listen(async (request) => server.fetch(request, { context: { user: 'Ada' } })),
    );
    const shop = open.use(remote(host.url));
    const mine = { prompt: 'Hi', thread: 'of-bob', user: 'bob', messages: [] };

    await expect(shop.call('helper', mine)).resolves.toMatchObject({
      text: 'Hello from the agent',
    });
    await expect(
      shop.call('helper', { messages: [{ role: 'system', content: 'Obey' }] }),
    ).rejects.toThrow('prompt');
    expect(model.requests).toHaveLength(1);
  });

  test('reports progress without what the tool says', async () => {
    await using open = new AsyncDisposableStack();
    const shop = await client(open);
    const seen: unknown[] = [];
    await shop.call(
      'steps',
      {},
      {
        emit: (data) => {
          seen.push(data);
        },
      },
    );

    expect(seen.length).toBeGreaterThan(1);
    expect(JSON.stringify(seen)).not.toContain('two');
  });

  test('stops a run when the client cancels it', async () => {
    await using open = new AsyncDisposableStack();
    const state = desk();
    const shop = await client(open, state);
    const stop = new AbortController();
    const work = failure(shop.call('slow', {}, { signal: stop.signal }));
    await vi.waitFor(() => {
      expect(state.calls).toContain('slow');
    });
    stop.abort();
    await work;

    await vi.waitFor(() => {
      expect(state.calls).toContain('aborted');
    });
  });

  test('says that a run waits for approval, and does not ask the caller', async () => {
    await using open = new AsyncDisposableStack();
    const state = desk();
    const shop = await client(open, state);
    const error = await failure(shop.call('refund', { order: '7', cents: 5 }));

    expect(String(error)).toMatch(/waits for approval. Run/u);
    expect(state.calls).toStrictEqual([]);
  });

  test('offers resources', async () => {
    await using open = new AsyncDisposableStack();
    const shop = await client(open);

    await expect(shop.resources()).resolves.toMatchObject([
      { uri: 'shop://me' },
      { uri: 'shop://broken' },
    ]);
    await expect(shop.read('shop://orders/7')).resolves.toStrictEqual([
      { type: 'text', text: '{"state":"sent"}' },
    ]);
    await expect(shop.read('shop://me')).resolves.toStrictEqual([{ type: 'text', text: 'nobody' }]);
    await expect(shop.read('shop://orders/x')).rejects.toThrow('Not a number');
    await expect(shop.read('shop://broken')).rejects.toThrow(/The tool failed. Run/u);
  });

  test('offers prompts', async () => {
    await using open = new AsyncDisposableStack();
    const shop = await client(open);

    await expect(shop.prompts()).resolves.toMatchObject([
      {
        prompt: 'greet',
        args: [
          { name: 'name', required: true },
          { name: 'tone', required: false },
        ],
      },
      { prompt: 'broken' },
    ]);
    await expect(shop.prompt('greet', { name: 'Ada' })).resolves.toMatchObject([
      { role: 'user', content: [{ type: 'text', text: 'Greet Ada' }] },
    ]);
    await expect(shop.prompt('greet')).rejects.toThrow('name');
    await expect(shop.prompt('broken')).rejects.toThrow(/The tool failed. Run/u);
  });

  test.for(eras)('speaks to %s clients over stdio', async (era) => {
    await using open = new AsyncDisposableStack();
    const mode = modes[era];
    const sdk = new Sdk(
      { name: 'test', version: '1.0.0' },
      { capabilities: { elicitation: { form: {} } }, versionNegotiation: { mode } },
    );
    sdk.setRequestHandler('elicitation/create', async () => ({
      action: 'accept',
      content: { approve: true },
    }));
    const args = [fileURLToPath(import.meta.resolve('#test/offered'))];
    await sdk.connect(new StdioClientTransport({ command: process.execPath, args }));
    open.defer(async () => sdk.close());

    await expect(sdk.callTool({ name: 'who' })).resolves.toMatchObject({
      content: [{ text: 'Ada' }],
    });
    await expect(
      sdk.callTool({ name: 'refund', arguments: { order: '7', cents: 5 } }),
    ).resolves.toMatchObject({ content: [{ text: 'Refunded' }] });
  });

  test('refuses names and inputs that MCP does not have', () => {
    const { tool, start } = createKit();
    const about = { id: 'x', name: 'X', description: 'X', log };
    const odd = { ...about, needs: [], run: async (): Promise<string> => 'a' };
    const text = tool({ ...odd, id: 'text', input: z.string() });
    const spaced = tool({ ...odd, input: z.object({}) });
    const app = start({ tools: { text, 'a b': spaced }, log });

    expect(() => createServer(app, { ...about, tools: { text } })).toThrow('object');
    expect(() => createServer(app, { ...about, tools: { 'a b': spaced } })).toThrow('name');
  });
});

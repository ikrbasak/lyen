import { createKit, createStore, mockModel } from '@lyen/core';
import { Client as Sdk, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { pino } from 'pino';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createServer } from '#src/index';
import type { Server } from '#src/index';
import { listen } from '#test/host';
import { key } from '#test/offer';
import { failure, log, remote } from '#test/set';

const about = { id: 'desk', name: 'Desk', description: 'Orders', log };
const { tool, agent, start } = createKit();

async function reach(open: AsyncDisposableStack, server: Server): Promise<string> {
  const { url } = open.use(
    await listen(async (request) => server.fetch(request, { caller: 'Ada' })),
  );
  return url;
}

async function speak(
  open: AsyncDisposableStack,
  url: string,
  mode: 'auto' | 'legacy',
): Promise<Sdk> {
  const sdk = new Sdk(
    { name: 'test', version: '1.0.0' },
    { capabilities: { elicitation: { form: {} } }, versionNegotiation: { mode } },
  );
  sdk.setRequestHandler('elicitation/create', async () => ({
    action: 'accept',
    content: { approve: true },
  }));
  await sdk.connect(new StreamableHTTPClientTransport(new URL(url)));
  open.defer(async () => sdk.close());
  return sdk;
}

function helped(): { server: Server; paid: string[] } {
  const paid: string[] = [];
  const refund = tool({
    id: 'refund',
    name: 'Refund',
    description: 'Pays back',
    input: z.object({ order: z.string() }),
    needs: [],
    approve: true,
    run: async ({ input }) => {
      paid.push(input.order);
      return 'Paid';
    },
  });
  const helper = agent({
    id: 'helper',
    name: 'Helper',
    description: 'Helps',
    instructions: 'Help',
    model: mockModel([[{ name: 'refund', input: { order: '7' } }], 'It is paid back.']),
    tools: { refund },
  });
  const store = createStore();
  const app = start({ agents: { helper }, store, log });
  const ask = { tools: ['helper' as const], key, store };
  return { server: createServer(app, { ...about, tools: { helper }, ask }), paid };
}

// A tool that fails in two ways, on a server that may tell about one of them.
function finds(): { server: Server; lines: string[] } {
  const lines: string[] = [];
  const write = (line: string): void => {
    lines.push(line);
  };
  const find = tool({
    id: 'find',
    name: 'Find',
    description: 'Finds an order',
    input: z.object({ id: z.string() }),
    needs: [],
    run: async ({ input, emit }): Promise<string> => {
      emit({ note: 'Looking', secret: 'hunter2' });
      throw input.id === 'gone' ? new RangeError('No such order') : new Error('hunter2');
    },
  });
  const server = createServer(start({ tools: { find }, log }), {
    ...about,
    log: pino({}, { write }),
    tools: { find },
    explain: (error) => (error instanceof RangeError ? error.message : undefined),
    progress: (event) => (event.type === 'data' ? 'Looking' : undefined),
  });
  return { server, lines };
}

describe('an app behind a server', () => {
  test('asks the caller before a tool of an agent runs', async () => {
    await using open = new AsyncDisposableStack();
    const { server, paid } = helped();
    const sdk = await speak(open, await reach(open, server), 'auto');
    const res = await sdk.callTool({ name: 'helper', arguments: { prompt: 'Refund order 7' } });

    expect(res).toMatchObject({ content: [{ text: 'It is paid back.' }] });
    expect(paid).toStrictEqual(['7']);
  });

  test('cannot ask an older client over HTTP, and says that the run waits', async () => {
    await using open = new AsyncDisposableStack();
    const { server, paid } = helped();
    const sdk = await speak(open, await reach(open, server), 'legacy');
    const res = await sdk.callTool({ name: 'helper', arguments: { prompt: 'Refund order 7' } });

    expect(res).toMatchObject({ isError: true });
    expect(JSON.stringify(res)).toContain('waits for approval');
    expect(paid).toStrictEqual([]);
  });

  test('tells what the user of Lyen lets it tell, and logs the rest', async () => {
    await using open = new AsyncDisposableStack();
    const { server, lines } = finds();
    const shop = open.use(remote(await reach(open, server)));
    const seen: unknown[] = [];
    const emit = (data: unknown): void => {
      seen.push(data);
    };
    const gone = await failure(shop.call('find', { id: 'gone' }, { emit }));
    const other = await failure(shop.call('find', { id: 'x' }));

    expect(String(gone)).toContain('No such order');
    expect(seen).toStrictEqual([
      expect.objectContaining({ type: 'progress', progress: 1, message: 'Looking' }),
    ]);
    expect(String(other)).not.toContain('hunter2');
    expect(lines.join('\n')).toContain('hunter2');
  });
});

import {
  McpServer,
  WebStandardStreamableHTTPServerTransport,
  acceptedContent,
  createMcpHandler,
  inputRequired,
} from '@modelcontextprotocol/server';
import type { CallToolResult, InputRequiredResult } from '@modelcontextprotocol/server';
import { z } from 'zod';

/** What a test can see and change of a server. */
// A picture of one pixel.
export const dot =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

export type Shop = {
  readonly calls: string[];
  /** Whether the server offers a tool that it did not have before. */
  grown: boolean;
};

const meta = '_meta';
const sure = z.object({ sure: z.boolean() });

function text(value: string): CallToolResult {
  return { content: [{ type: 'text', text: value }] };
}

function basics(server: McpServer, state: Shop): void {
  server.registerTool(
    'add',
    {
      title: 'Add numbers',
      description: 'Adds two numbers',
      inputSchema: z.object({ left: z.number(), right: z.number() }),
      outputSchema: z.object({ sum: z.number() }),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async ({ left, right }) => {
      state.calls.push('add');
      const structuredContent = { sum: left + right };
      return { ...text(JSON.stringify(structuredContent)), structuredContent };
    },
  );
  server.registerTool('shop.fail', { description: 'Fails' }, async () => {
    state.calls.push('fail');
    return { ...text('No such order'), isError: true };
  });
  server.registerTool('crash', { description: 'Ends the process' }, async () => {
    process.kill(process.pid, 'SIGKILL');
    await Promise.withResolvers<never>().promise;
    return text('never');
  });
  server.registerTool('picture', { description: 'Draws' }, async () => ({
    content: [
      { type: 'text', text: 'Here' },
      { type: 'image', data: 'aGk=', mimeType: 'image/png' },
      { type: 'image', data: dot, mimeType: 'image/png' },
      { type: 'resource_link', uri: 'shop://orders/7', name: 'Order 7' },
      { type: 'resource', resource: { uri: 'shop://note', text: 'A note' } },
      { type: 'resource', resource: { uri: 'shop://blob', blob: 'aGk=', mimeType: 'a/b' } },
    ],
  }));
}

function special(server: McpServer, state: Shop): void {
  server.registerTool('slow', { description: 'Takes long' }, async (ctx) => {
    state.calls.push('slow');
    const token = ctx.mcpReq[meta]?.progressToken;
    if (token !== undefined) {
      const params = { progressToken: token, progress: 1, total: 2, message: 'Half' };
      await ctx.mcpReq.notify({ method: 'notifications/progress', params });
    }
    ctx.mcpReq.signal.addEventListener('abort', () => {
      state.calls.push('aborted');
    });
    await Promise.withResolvers<never>().promise;
    return text('never');
  });
  server.registerTool('who', { description: 'Tells who asks' }, async (ctx) =>
    text(ctx.http?.req?.headers.get('authorization') ?? 'nobody'),
  );
  server.registerTool(
    'refund',
    { description: 'Pays back', inputSchema: z.object({ order: z.string() }) },
    async ({ order }, ctx): Promise<CallToolResult | InputRequiredResult> => {
      state.calls.push('refund');
      const answer = acceptedContent(ctx.mcpReq.inputResponses, 'sure', sure);
      if (ctx.mcpReq.inputResponses === undefined) {
        const ask = inputRequired.elicit({ message: `Refund ${order}?`, requestedSchema: sure });
        return inputRequired({ inputRequests: { sure: ask }, requestState: `state ${order}` });
      }
      const note = ctx.mcpReq.requestState<string>();
      return text(answer?.sure === true ? `Refunded, ${note}` : 'Kept');
    },
  );
  if (state.grown) {
    server.registerTool('new', { description: 'Was not there before' }, async () => text('new'));
  }
}

function more(server: McpServer): void {
  server.registerResource('note', 'shop://note', { mimeType: 'text/plain' }, async ({ href }) => ({
    contents: [{ uri: href, text: 'A note', mimeType: 'text/plain' }],
  }));
  server.registerPrompt(
    'greet',
    { description: 'Greets', argsSchema: z.object({ name: z.string() }) },
    async ({ name }) => ({
      messages: [
        { role: 'user', content: { type: 'text', text: `Greet ${name}` } },
        { role: 'assistant', content: { type: 'text', text: 'Hello' } },
        { role: 'user', content: { type: 'image', data: 'aGk=', mimeType: 'image/png' } },
      ],
    }),
  );
}

export function shop(): Shop {
  return { calls: [], grown: false };
}

export function build(state: Shop): McpServer {
  const server = new McpServer({ name: 'shop', version: '1.0.0' });
  basics(server, state);
  special(server, state);
  more(server);
  return server;
}

// Answers web requests, in the current version of the protocol and, without sessions, in older ones.
export function modern(state: Shop): (request: Request) => Promise<Response> {
  return createMcpHandler(() => build(state)).fetch;
}

// Answers like a server from before 2026: a handshake, and a session that the process remembers.
export function older(state: Shop): (request: Request) => Promise<Response> {
  const sessions = new Map<string, WebStandardStreamableHTTPServerTransport>();
  return async (request) => {
    const id = request.headers.get('mcp-session-id');
    const old = sessions.get(id ?? '');
    if (id !== null && !old) {
      const error = { code: -32_001, message: 'Session not found' };
      return Response.json({ jsonrpc: '2.0', error, id: 1 }, { status: 404 });
    }
    const transport =
      old ??
      new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: (): string => crypto.randomUUID(),
        onsessioninitialized: (key): void => {
          sessions.set(key, transport);
        },
      });
    if (!old) {
      await build(state).connect(transport);
    }
    return transport.handleRequest(request);
  };
}

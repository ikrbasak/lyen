import {
  McpServer,
  ProtocolError,
  ProtocolErrorCode,
  ResourceTemplate,
} from '@modelcontextprotocol/server';
import type {
  CallToolResult,
  GetPromptResult,
  InputRequiredResult,
  ReadResourceResult,
  ServerContext,
  ToolAnnotations,
  Variables,
} from '@modelcontextprotocol/server';
import type { Hints } from '#src/options';
import { asker } from '#src/serve/ask';
import { isbag } from '#src/serve/desk';
import type { Bag, Desk, LooseOptions } from '#src/serve/desk';
import { describe } from '#src/serve/input';
import { PublicError, perform } from '#src/serve/run';
import type { Job } from '#src/serve/run';

function textof(data: unknown): string {
  return typeof data === 'string' ? data : (JSON.stringify(data) ?? '');
}

function annotate({ readonly, destructive, idempotent, open }: Hints = {}): ToolAnnotations {
  return {
    ...(readonly !== undefined && { readOnlyHint: readonly }),
    ...(destructive !== undefined && { destructiveHint: destructive }),
    ...(idempotent !== undefined && { idempotentHint: idempotent }),
    ...(open !== undefined && { openWorldHint: open }),
  };
}

function tell({ opts }: Desk, error: unknown): string {
  if (error instanceof PublicError) {
    return error.message;
  }
  opts.log.error({ err: error }, 'A request of an MCP client failed');
  return 'The tool failed';
}

// Clients of tools expect a failure as a result, which their model can read.
async function call(desk: Desk, job: Job): Promise<CallToolResult | InputRequiredResult> {
  try {
    const state = job.ctx.mcpReq.requestState();
    const ask = asker(desk, job);
    if (state !== undefined && !(ask && typeof state === 'string')) {
      throw new PublicError('This tool takes no answers');
    }
    const res =
      ask && typeof state === 'string'
        ? await ask.resume(state)
        : await perform(desk, job, ask?.pause);
    if ('pause' in res) {
      return res.pause;
    }
    const { data } = res;
    return {
      content: [{ type: 'text', text: textof(data) }],
      ...(isbag(data) && { structuredContent: { ...data } }),
    };
  } catch (error) {
    return { content: [{ type: 'text', text: tell(desk, error) }], isError: true };
  }
}

// Resources and prompts have no failed result, only errors.
async function get(desk: Desk, job: Job): Promise<unknown> {
  try {
    const res = await perform(desk, job);
    return 'data' in res ? res.data : undefined;
  } catch (error) {
    throw new ProtocolError(ProtocolErrorCode.InternalError, tell(desk, error));
  }
}

function resources(server: McpServer, desk: Desk): void {
  for (const [name, { tool, uri, media }] of Object.entries(desk.opts.resources ?? {})) {
    const read = async (at: URL, input: Bag, ctx: ServerContext): Promise<ReadResourceResult> => {
      const data = await get(desk, { name, tool, input, ctx });
      const mimeType = media ?? (typeof data === 'string' ? 'text/plain' : 'application/json');
      return { contents: [{ uri: at.href, mimeType, text: textof(data) }] };
    };
    const about = {
      title: tool.name,
      description: tool.description,
      ...(media !== undefined && { mimeType: media }),
    };
    if (uri.includes('{')) {
      const template = new ResourceTemplate(uri, { list: undefined });
      server.registerResource(name, template, about, async (at, input: Variables, ctx) =>
        read(at, input, ctx),
      );
    } else {
      server.registerResource(name, uri, about, async (at, ctx) => read(at, {}, ctx));
    }
  }
}

function prompts(server: McpServer, desk: Desk): void {
  for (const [name, tool] of Object.entries(desk.opts.prompts ?? {})) {
    const { name: title, description } = tool;
    server.registerPrompt(
      name,
      { title, description, argsSchema: describe(name, tool) },
      async (input, ctx): Promise<GetPromptResult> => {
        const text = textof(await get(desk, { name, tool, input, ctx }));
        return { description, messages: [{ role: 'user', content: { type: 'text', text } }] };
      },
    );
  }
}

const valid = /^[\w.-]{1,128}$/u;

/**
 * Finds mistakes when the server is made, not when the first client comes.
 * Throws if a name or an input does not fit MCP.
 *
 * @param opts - The options of the server.
 */
export function inspect(opts: LooseOptions): void {
  const { tools = {}, prompts: texts = {} } = opts;
  for (const [name, tool] of [...Object.entries(tools), ...Object.entries(texts)]) {
    if (!valid.test(name)) {
      throw new Error(`The name "${name}" must have 1 to 128 letters, digits, "-", "_" and "."`);
    }
    describe(name, tool);
  }
}

/**
 * Makes the SDK's server for one request, or for one program.
 *
 * @param desk - The app, and whom to answer.
 * @returns A server that is not connected yet.
 */
export function build(desk: Desk): McpServer {
  const { id, name: title, description, version = '1.0.0', instructions, log } = desk.opts;
  const { tools = {}, hints = {} } = desk.opts;
  function note(...args: unknown[]): void {
    log.debug({ server: id, note: args.map(String).join(' ') }, 'MCP');
  }
  const fixed = { listChanged: false };
  const server = new McpServer(
    { name: id, title, description, version },
    {
      ...(instructions !== undefined && { instructions }),
      capabilities: {
        tools: fixed,
        ...(desk.opts.resources && { resources: fixed }),
        ...(desk.opts.prompts && { prompts: fixed }),
      },
      logger: { debug: note, warn: note },
    },
  );
  for (const [name, tool] of Object.entries(tools)) {
    server.registerTool(
      name,
      {
        title: tool.name,
        description: tool.description,
        inputSchema: describe(name, tool),
        annotations: annotate(Object.hasOwn(hints, name) ? hints[name] : undefined),
      },
      async (input, ctx) => call(desk, { name, tool, input, ctx }),
    );
  }
  resources(server, desk);
  prompts(server, desk);
  return server;
}

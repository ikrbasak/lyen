import { createHash } from 'node:crypto';
import { createKit } from '@lyen/core';
import type { Logger, Schema } from '@lyen/core';
import type { Tool } from '@modelcontextprotocol/client';
import { show } from '#src/content';
import { ConnectionError } from '#src/error';
import type { Link } from '#src/link';
import { schemaof } from '#src/schema';
import type { Args, Client, Hints, RemoteTool, ToolInfo, ToolsOptions } from '#src/options';

// Providers allow 64 characters in the name of a tool.
const cfg = { name: 64, hash: 8, tools: 1000 } as const;

function hint({ annotations = {} }: Tool): Hints {
  const { readOnlyHint, destructiveHint, idempotentHint, openWorldHint } = annotations;
  return {
    ...(readOnlyHint !== undefined && { readonly: readOnlyHint }),
    ...(destructiveHint !== undefined && { destructive: destructiveHint }),
    ...(idempotentHint !== undefined && { idempotent: idempotentHint }),
    ...(openWorldHint !== undefined && { open: openWorldHint }),
  };
}

export function inform(tool: Tool): ToolInfo {
  const { name, title, annotations, description } = tool;
  const label = title ?? annotations?.title ?? name;
  return { tool: name, name: label, description: description ?? label, hints: hint(tool) };
}

// The same tool always gets the same key, whatever else the server offers.
function keyof(id: string, name: string): string {
  const plain = `${id}_${name.replaceAll(/[^\w-]/gu, '_')}`;
  if (plain === `${id}_${name}` && plain.length <= cfg.name) {
    return plain;
  }
  // Without the hash, `a.b` and `a_b` would be the same.
  const hash = createHash('sha256').update(name).digest('hex').slice(0, cfg.hash);
  return `${plain.slice(0, cfg.name - cfg.hash - 1)}_${hash}`;
}

function wanted({ only }: ToolsOptions, info: ToolInfo): boolean {
  if (only === undefined) {
    return true;
  }
  return typeof only === 'function' ? only(info) : only.includes(info.tool);
}

type Desk = {
  readonly id: string;
  readonly log: Logger;
  readonly link: Link;
  readonly call: Client['call'];
};

/** What gives the tools of a server. */
export type Catalog = {
  readonly list: (signal?: AbortSignal) => Promise<readonly Tool[]>;
  readonly tools: Client['tools'];
};

const { tool: define } = createKit();

type Made = Pick<Desk, 'id' | 'call'> & Pick<ToolsOptions, 'approve'>;

function make({ id, call, approve }: Made, from: Tool, input: Schema<Args>): RemoteTool {
  const info = inform(from);
  return define({
    id: keyof(id, info.tool),
    name: info.name,
    description: info.description,
    input,
    needs: [],
    approve:
      typeof approve === 'boolean'
        ? approve
        : ({ input: args, run, signal }): boolean | Promise<boolean> =>
            approve({ tool: info, input: args, run, signal }),
    show,
    run: async ({ input: args, signal, emit, step, ask }) =>
      call(info.tool, args, { signal, emit, step, ask }),
  });
}

/**
 * Turns the tools of a server into tools of Lyen.
 *
 * @param desk - The client.
 * @returns Functions that ask the server for its tools.
 */
export function catalog(desk: Desk): Catalog {
  const { id, log, link, call } = desk;
  // Preparing a schema takes longer than all else here, and lists rarely change.
  const known = { schemas: new Map<string, Schema<Args>>() };

  async function list(signal?: AbortSignal): Promise<readonly Tool[]> {
    const { tools } = await link.use(
      async (client, sending) => client.listTools(undefined, sending),
      { signal, safe: true },
    );
    if (tools.length > cfg.tools) {
      throw new ConnectionError(id, 'invalid', {
        cause: new RangeError(`The server has more than ${cfg.tools} tools`),
      });
    }
    return tools;
  }

  function build(all: readonly Tool[], opts: ToolsOptions): Record<string, RemoteTool> {
    const schemas = new Map<string, Schema<Args>>();
    const tools = all.flatMap((from): readonly (readonly [string, RemoteTool])[] => {
      if (!wanted(opts, inform(from))) {
        return [];
      }
      const text = JSON.stringify(from.inputSchema);
      try {
        const input = known.schemas.get(text) ?? schemaof<Args>(from.inputSchema);
        schemas.set(text, input);
        return [[keyof(id, from.name), make({ id, call, approve: opts.approve }, from, input)]];
      } catch (error) {
        // One broken tool must not hide the others.
        log.warn({ server: id, tool: from.name, err: error }, 'MCP tool has an invalid schema');
        return [];
      }
    });
    known.schemas = schemas;
    return Object.fromEntries(tools);
  }

  const res: Catalog = {
    list,
    tools: async (opts) => {
      const { signal, optional = false, only } = opts;
      try {
        const all = await list(signal);
        const names = new Set(all.map(({ name }) => name));
        const gone = typeof only === 'object' ? only.filter((name) => !names.has(name)) : [];
        if (gone.length > 0) {
          log.warn({ server: id, tools: gone }, 'MCP server does not have these tools');
        }
        return build(all, opts);
      } catch (error) {
        if (optional && error instanceof ConnectionError) {
          log.warn({ server: id, err: error }, 'MCP server gives no answer, going on without it');
          return {};
        }
        throw error;
      }
    },
  };
  return res;
}

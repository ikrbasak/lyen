import type { App, Tools } from '@lyen/core';
import type { McpServer } from '@modelcontextprotocol/server';
import {
  createMcpHandler,
  hostHeaderValidationResponse,
  originValidationResponse,
} from '@modelcontextprotocol/server';
import { sealer } from '#src/serve/ticket';
import { build, inspect } from '#src/serve/build';
import type { Bag, LooseOptions, Runner, Visit } from '#src/serve/desk';
import type {
  Local,
  Offer,
  OfferedResources,
  Server,
  ServerOptions,
  Wanted,
} from '#src/serve/options';

type None = Record<never, never>;
type Loose = { readonly context?: Bag; readonly caller?: string };
type LooseServer = {
  readonly fetch: (request: Request, more?: Loose) => Promise<Response>;
  readonly stdio: (more?: Loose) => Promise<Local>;
} & Pick<Server, 'id' | 'name' | 'description'>;

/**
 * Offers tools, agents and workflows of an app to MCP clients. Only what you
 * list can be reached, and clients get what a model would see of a result.
 *
 * It starts nothing. Connect `fetch` to your own web server, after your own
 * sign-in, or call `stdio` in a program that clients start. Throws if a name or
 * an input does not fit MCP, or if the key of `ask` is too short.
 *
 * @param app - The app.
 * @param opts - What to offer.
 * @returns The server.
 *
 * @example
 * ```ts
 * const server = createServer(app, {
 *   id: "shop",
 *   name: "Shop",
 *   description: "Orders and refunds",
 *   tools: { order, support },
 *   log,
 * });
 * hono.all("/mcp", (c) => server.fetch(c.req.raw, { context: { user: c.get("user") } }));
 * ```
 */
// Two signatures for the same reason as `start` of core: a tool that is looked up
// by its name cannot be linked to its own input.
export function createServer<
  TTools extends Tools<never>,
  TContext,
  TOffer extends Offer<TTools> = None,
  TPrompts extends Offer<TTools> = None,
  TResources extends OfferedResources<TTools> = None,
>(
  app: App<TTools, TContext>,
  opts: ServerOptions<TTools, TOffer, TPrompts, TResources>,
): Server<Wanted<TContext, TOffer, TPrompts, TResources>>;
export function createServer(app: Runner, opts: LooseOptions): LooseServer {
  const { id, name, description, log, ask, hosts, origins = [] } = opts;
  inspect(opts);
  if (ask) {
    sealer(ask, '');
  }
  function failed(error: Error): void {
    log.warn({ err: error, server: id }, 'An MCP request was not valid');
  }
  function refuse(request: Request): Response | undefined {
    const res =
      (hosts && hostHeaderValidationResponse(request, [...hosts])) ??
      originValidationResponse(request, [...origins]);
    if (res) {
      const { headers } = request;
      const from = { host: headers.get('host'), origin: headers.get('origin') };
      log.warn({ server: id, ...from }, 'An MCP request came from a wrong place');
    }
    return res;
  }
  function serve(visit: Visit): () => McpServer {
    return () => build({ app, opts, ...visit });
  }
  const res = {
    id,
    name,
    description,
    fetch: async (request: Request, { context = {}, caller }: Loose = {}): Promise<Response> => {
      if (ask && caller === undefined) {
        throw new TypeError('With `ask`, `fetch` needs to know the `caller`');
      }
      // One handler for each request, so that no request can see the context of another.
      const handler = createMcpHandler(serve({ context, caller: caller ?? '' }), {
        onerror: failed,
        maxSubscriptions: 0,
      });
      return refuse(request) ?? handler.fetch(request);
    },
    stdio: async ({ context = {} }: Loose = {}): Promise<Local> => {
      const { serveStdio } = await import('@modelcontextprotocol/server/stdio');
      const local = serveStdio(serve({ context, caller: 'local' }), {
        onerror: failed,
        maxSubscriptions: 0,
      });
      const close = async (): Promise<void> => local.close();
      return { close, [Symbol.asyncDispose]: close };
    },
  };
  return res;
}

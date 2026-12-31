import { StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { Transport } from '@modelcontextprotocol/client';
import type { ClientOptions, LocalServer, RemoteServer } from '#src/options';

export const cfg = { max: 10_485_760, version: '1.0.0' } as const;

/** The most that a reply can hold, and what to do when one holds more. */
type Limit = { readonly max: number; readonly flood: (error: RangeError) => void };

// Ends a reply at the limit, before the rest of it is in memory.
function limited(response: Response, { max, flood }: Limit): Response {
  if (!response.body) {
    return response;
  }
  // An event stream can stay open for long, so only each event counts.
  const events = response.headers.get('content-type')?.startsWith('text/event-stream') === true;
  const newline = 10;
  const seen = { size: 0, last: 0 };
  const count = new TransformStream<Uint8Array, Uint8Array>({
    transform: (chunk, out): void => {
      for (const byte of events ? chunk : []) {
        // An empty line ends an event.
        seen.size = byte === newline && seen.last === newline ? 0 : seen.size + 1;
        seen.last = byte;
      }
      seen.size += events ? 0 : chunk.byteLength;
      if (seen.size > max) {
        const error = new RangeError(`A reply is larger than ${max} bytes`);
        flood(error);
        throw error;
      }
      out.enqueue(chunk);
    },
  });
  const { status, statusText, headers } = response;
  return new Response(response.body.pipeThrough(count), { status, statusText, headers });
}

type Fetch = NonNullable<RemoteServer['fetch']>;

// Adds the headers of the user, but only for the server itself. The requests of
// OAuth go to other places, which the server names.
function sender({ url, headers = {}, fetch: send = fetch }: RemoteServer, limit: Limit): Fetch {
  const { origin } = new URL(url);
  return async (to, init) => {
    const all = new Headers(init?.headers);
    if (new URL(to).origin === origin) {
      const own = typeof headers === 'function' ? await headers() : headers;
      for (const [key, value] of Object.entries(own)) {
        if (!all.has(key)) {
          all.set(key, value);
        }
      }
    }
    return limited(await send(to, { ...init, headers: all }), limit);
  };
}

export function remote(server: RemoteServer, limit: Limit): StreamableHTTPClientTransport {
  const { url, auth } = server;
  return new StreamableHTTPClientTransport(new URL(url), {
    fetch: sender(server, limit),
    ...(auth && { authProvider: auth }),
  });
}

async function local(server: LocalServer, opts: ClientOptions): Promise<Transport> {
  // Loaded only when needed, because it starts processes and so runs only on Node.
  const { StdioClientTransport } = await import('@modelcontextprotocol/client/stdio');
  const { command, args = [], env, cwd } = server;
  const transport = new StdioClientTransport({
    command,
    args: [...args],
    stderr: 'pipe',
    maxBufferSize: opts.max ?? cfg.max,
    ...(env && { env: { ...env } }),
    ...(cwd !== undefined && { cwd }),
  });
  transport.stderr?.on('data', (chunk: unknown) => {
    opts.log.debug({ server: opts.id, text: String(chunk) }, 'MCP server wrote');
  });
  return transport;
}

export async function reach(opts: ClientOptions, flood: Limit['flood']): Promise<Transport> {
  const { server, max = cfg.max } = opts;
  return 'url' in server ? remote(server, { max, flood }) : local(server, opts);
}

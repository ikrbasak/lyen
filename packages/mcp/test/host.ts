import { once } from 'node:events';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';

type Answer = (request: Request) => Promise<Response>;

/** A real HTTP server on this machine. */
export type Host = {
  readonly url: string;
  /** What answers now. A test can replace it. */
  answer: Answer;
} & AsyncDisposable;

async function serve(host: Host, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const gone = new AbortController();
  res.on('close', () => {
    gone.abort();
  });
  const method = req.method ?? 'GET';
  const request = new Request(new URL(req.url ?? '/', host.url), {
    method,
    headers: Object.entries(req.headers).map(([key, value]): [string, string] => [
      key,
      String(value),
    ]),
    signal: gone.signal,
    ...(method === 'POST' && { body: Buffer.concat(await req.toArray()) }),
  });
  const response = await host.answer(request);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (response.body) {
    Readable.fromWeb(response.body)
      .on('error', () => {
        res.destroy();
      })
      .pipe(res);
  } else {
    res.end();
  }
}

export async function listen(answer: Answer, port = 0): Promise<Host> {
  const server = createServer();
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const at = server.address();
  const host: Host = {
    url: `http://127.0.0.1:${typeof at === 'object' ? at?.port : ''}/mcp`,
    answer,
    [Symbol.asyncDispose]: async () => {
      server.closeAllConnections();
      server.close();
    },
  };
  server.on('request', (req, res) => {
    void serve(host, req, res);
  });
  return host;
}

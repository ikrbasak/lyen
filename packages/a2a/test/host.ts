import { once } from 'node:events';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { onTestFinished } from 'vitest';

type Answer = (request: Request) => Promise<Response>;

/** A real HTTP server on this machine, which ends with the test. */
export type Host = {
  readonly url: string;
  /** What answers now. A test can replace it. */
  answer: Answer;
  /** Breaks all connections, as a crash or a lost network does. */
  readonly cut: () => void;
};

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

export async function listen(answer: Answer): Promise<Host> {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const at = server.address();
  const host: Host = {
    url: `http://127.0.0.1:${typeof at === 'object' ? at?.port : ''}`,
    answer,
    cut: () => {
      server.closeAllConnections();
    },
  };
  server.on('request', (req, res) => {
    void serve(host, req, res);
  });
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  return host;
}

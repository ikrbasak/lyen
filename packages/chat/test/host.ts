import { once } from 'node:events';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { onTestFinished } from 'vitest';

/** What a client asked for. */
export type Asked = {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingMessage['headers'];
  readonly body: string;
};

/** What to answer. A body that is not a text is sent as JSON. */
export type Told = {
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: unknown;
};

type Answer = (asked: Asked, res: ServerResponse) => Promise<Told | undefined>;

async function serve(answer: Answer, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { method = '', url = '', headers } = req;
  const body = Buffer.concat(await req.toArray()).toString('utf8');
  const told = await answer({ method, path: url, headers, body }, res);
  // Without anything to tell, the answer is written by whoever was asked.
  if (told) {
    const raw = typeof told.body === 'string' || told.body instanceof Uint8Array;
    const type = raw ? {} : { 'content-type': 'application/json' };
    res.writeHead(told.status ?? 200, { ...type, ...told.headers });
    res.end(raw ? told.body : JSON.stringify(told.body ?? {}));
  }
}

// A real HTTP server on this machine, which ends with the test.
export async function host(
  answer: Answer,
): Promise<{ readonly url: string; readonly server: Server }> {
  const server = createServer((req, res) => {
    void serve(answer, req, res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  const at = server.address();
  return { server, url: `http://127.0.0.1:${typeof at === 'object' ? at?.port : ''}` };
}

import { once } from 'node:events';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';

/** What a test can see of a server. */
export type Site = AsyncDisposable & {
  /** Its host, by the name that was asked for. */
  readonly host: string;
  readonly url: string;
  /** Each request that arrived, such as `GET /cart`. */
  readonly hits: string[];
  /** The bodies of forms. */
  readonly sent: string[];
};

type Page = string | ((req: IncomingMessage, res: ServerResponse) => void);

/** The pages of a site by their path. */
export type Pages = Readonly<Record<string, Page>>;

async function bodyof(req: IncomingMessage): Promise<string> {
  const parts = await Array.fromAsync(req, String);
  return parts.join('');
}

// Serves pages on this machine. Two names make two sites for a browser.
export async function serve(
  pages: Pages,
  name: 'localhost' | '127.0.0.1' = 'localhost',
): Promise<Site> {
  const hits: string[] = [];
  const sent: string[] = [];
  async function reply(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const { pathname } = new URL(req.url ?? '/', 'http://x');
    hits.push(`${req.method} ${pathname}`);
    const body = await bodyof(req);
    sent.push(...(body === '' ? [] : [body]));
    const page = pages[pathname];
    if (typeof page === 'function') {
      page(req, res);
      return;
    }
    res.writeHead(page === undefined ? 404 : 200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(page === undefined ? 'Not found' : `<title>${pathname}</title>${page}`);
  }
  const server = createServer((req, res) => {
    void reply(req, res);
  });
  server.on('upgrade', (req, socket) => {
    hits.push(`UPGRADE ${req.url}`);
    socket.destroy();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const at = server.address();
  const port = typeof at === 'object' && at ? at.port : 0;
  const host = `${name}:${port}`;
  return {
    host,
    url: `http://${host}`,
    hits,
    sent,
    [Symbol.asyncDispose]: async (): Promise<void> => {
      server.closeAllConnections();
      server.close();
      await once(server, 'close');
    },
  };
}

export function redirect(to: string): (req: IncomingMessage, res: ServerResponse) => void {
  return (_req, res) => {
    res.writeHead(302, { location: to }).end();
  };
}

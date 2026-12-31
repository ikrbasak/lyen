import { once } from 'node:events';
import { createServer, request } from 'node:http';
import type { ClientRequest, IncomingMessage, ServerResponse } from 'node:http';
import { connect } from 'node:net';
import type { Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { allows, locate } from '#src/hosts';
import type { Hosts } from '#src/hosts';

const cfg = {
  ok: 200,
  refused: 403,
  unknown: 407,
  broken: 502,
  ports: { plain: 80, secure: 443 },
  wait: 30_000,
} as const;

/** An address that only the gate answers, to find out whether a browser uses it. */
export const proof = { url: 'http://gate.invalid/', text: 'lyen' } as const;

/** Who uses the gate. */
type Guest = {
  /** How many bytes it may still get. */
  left: number;
  /** Learns that a host was refused, or that there was too much data. */
  readonly refuse: (host: string, why: 'host' | 'size') => void;
};

/** What a browser needs to go through the gate. */
export type Pass = {
  readonly server: string;
  readonly username: string;
  readonly password: string;
};

/**
 * A proxy on this machine that every connection of a browser goes through, so
 * that no redirect, frame, worker or socket leads to a host that is not allowed.
 */
export type Gate = {
  /** Lets one customer in, with a limit of bytes. */
  readonly admit: (guest: Guest) => Promise<{ readonly pass: Pass; readonly leave: () => void }>;
  readonly close: () => Promise<void>;
};

// The address of a request, whether it is a tunnel or not.
function target({ method, url = '' }: IncomingMessage): URL | undefined {
  const through = method === 'CONNECT';
  // A browser asks for a tunnel to port 80 for a WebSocket without encryption.
  const kind = url.endsWith(':80') ? 'http' : 'https';
  return URL.parse(through ? `${kind}://${url}` : url) ?? undefined;
}

function secret(guests: ReadonlyMap<string, Guest>, req: IncomingMessage): Guest | undefined {
  const [, text = ''] = (req.headers['proxy-authorization'] ?? '').split(' ');
  return guests.get(Buffer.from(text, 'base64').toString());
}

// Counts what comes in, and cuts the connection when it is too much.
function count(guest: Guest, stream: Duplex | IncomingMessage): void {
  stream.on('data', (part: Buffer) => {
    guest.left -= part.length;
    if (guest.left < 0) {
      stream.destroy(new Error('Too much data'));
    }
  });
}

async function reach(host: string, port: number): Promise<Socket> {
  const socket = connect({ host, port });
  // Without a listener, a late error would end the program.
  socket.on('error', () => {
    socket.destroy();
  });
  try {
    await once(socket, 'connect', { signal: AbortSignal.timeout(cfg.wait) });
    return socket;
  } catch (error) {
    socket.destroy();
    throw error;
  }
}

// Connects to the address that was checked, so that a name cannot lead elsewhere in between.
async function dial(hosts: Hosts, guest: Guest, url: URL): Promise<Socket | undefined> {
  if (guest.left <= 0) {
    guest.refuse(url.host, 'size');
    return undefined;
  }
  const known = allows([...hosts.pages, ...hosts.assets], url);
  const places = known ? await locate(url, hosts.internal) : [];
  if (places.length === 0) {
    guest.refuse(url.host, 'host');
    return undefined;
  }
  const usual = url.protocol === 'http:' ? cfg.ports.plain : cfg.ports.secure;
  const port = url.port === '' ? usual : Number(url.port);
  for (const [at, place] of places.entries()) {
    try {
      return await reach(place, port);
    } catch (error) {
      if (at === places.length - 1) {
        throw error;
      }
    }
  }
  return undefined;
}

const challenge = { 'proxy-authenticate': 'Basic realm="lyen"' } as const;

type Pair = { readonly req: IncomingMessage; readonly res: ServerResponse };

async function send(guest: Guest, answer: IncomingMessage, res: ServerResponse): Promise<void> {
  count(guest, answer);
  res.writeHead(answer.statusCode ?? cfg.broken, answer.rawHeaders);
  await pipeline(answer, res);
}

async function answered(out: ClientRequest): Promise<IncomingMessage> {
  const { promise, resolve, reject } = Promise.withResolvers<IncomingMessage>();
  out.once('response', resolve);
  // An answer that is cut off later is an error of the request too.
  out.on('error', reject);
  return promise;
}

async function forward(hosts: Hosts, guest: Guest | undefined, pair: Pair): Promise<void> {
  const { req, res } = pair;
  const url = target(req);
  if (!guest) {
    res.writeHead(cfg.unknown, challenge).end();
    return;
  }
  if (url?.href === proof.url) {
    res.writeHead(cfg.ok, { 'content-type': 'text/plain' }).end(proof.text);
    return;
  }
  const socket = url && (await dial(hosts, guest, url));
  if (!url || !socket) {
    res.writeHead(cfg.refused, { 'content-type': 'text/plain' }).end('Blocked');
    return;
  }
  const { 'proxy-authorization': _own, 'proxy-connection': _kind, ...headers } = req.headers;
  const path = url.pathname + url.search;
  const out = request({ createConnection: () => socket, path, method: req.method, headers });
  res.on('close', () => {
    socket.destroy();
  });
  req.pipe(out);
  await send(guest, await answered(out), res);
}

async function tunnel(
  hosts: Hosts,
  guest: Guest | undefined,
  { req, socket }: { readonly req: IncomingMessage; readonly socket: Duplex },
): Promise<void> {
  const url = target(req);
  if (!guest) {
    const [[name, value] = []] = Object.entries(challenge);
    socket.end(`HTTP/1.1 ${cfg.unknown} Who\r\n${name}: ${value}\r\ncontent-length: 0\r\n\r\n`);
    return;
  }
  const out = url && (await dial(hosts, guest, url));
  if (!out) {
    socket.end(`HTTP/1.1 ${cfg.refused} Blocked\r\ncontent-length: 0\r\n\r\n`);
    return;
  }
  socket.on('close', () => {
    out.destroy();
  });
  socket.write(`HTTP/1.1 ${cfg.ok} OK\r\n\r\n`);
  count(guest, out);
  await Promise.all([pipeline(socket, out), pipeline(out, socket)]);
}

// A broken connection is the problem of the page. The browser tells it.
async function calm(work: Promise<void>, end: () => void): Promise<void> {
  try {
    await work;
  } catch {
    end();
  }
}

/**
 * Opens a gate.
 *
 * @param hosts - The hosts that it lets through.
 * @returns The gate. It listens only on this machine, and only for those with a pass.
 */
export async function gate(hosts: Hosts): Promise<Gate> {
  const guests = new Map<string, Guest>();
  const server = createServer();
  server.on('request', (req, res) => {
    void calm(forward(hosts, secret(guests, req), { req, res }), () => {
      if (!res.headersSent) {
        res.writeHead(cfg.broken);
      }
      res.end();
    });
  });
  server.on('connect', (req, socket) => {
    socket.on('error', () => {
      socket.destroy();
    });
    void calm(tunnel(hosts, secret(guests, req), { req, socket }), () => {
      socket.destroy();
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  // The gate alone does not keep a program alive.
  server.unref();
  const at = server.address();
  if (typeof at !== 'object' || !at) {
    throw new Error('The gate has no port');
  }
  const { port } = at;
  const res: Gate = {
    admit: async (guest) => {
      const pass = {
        server: `http://127.0.0.1:${port}`,
        username: crypto.randomUUID(),
        password: crypto.randomUUID(),
      };
      const key = `${pass.username}:${pass.password}`;
      guests.set(key, guest);
      return {
        pass,
        leave: (): void => {
          guests.delete(key);
        },
      };
    },
    close: async () => {
      server.closeAllConnections();
      server.close();
    },
  };
  return res;
}

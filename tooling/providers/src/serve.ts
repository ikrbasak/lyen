import { once } from 'node:events';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { text } from 'node:stream/consumers';
import { anthropic } from '#src/anthropic';
import { chat } from '#src/chat';
import { google } from '#src/google';
import { RefusedError, isjson, need, parse } from '#src/json';
import { responses } from '#src/responses';
import type { Answer, Api, Dialect, Received, Reply, Script, Seen, Written } from '#src/types';

/** A provider on this machine. */
export type Server = {
  /** Its address, without a path. */
  readonly url: string;
  /** What it got, in order, also what it refused. */
  readonly requests: readonly Received[];
  /** What it told clients that sent something wrong. */
  readonly refused: readonly string[];
  /** Waits until it has got so many requests. */
  readonly arrived: (count: number) => Promise<void>;
  /** Waits until a client has gone away before its answer ended. */
  readonly left: () => Promise<void>;
  readonly close: () => Promise<void>;
};

const dialects: Readonly<Record<Api, Dialect>> = {
  openai: responses,
  compatible: chat,
  anthropic,
  google,
};

type Bell = { readonly ring: () => void; readonly until: (done: () => boolean) => Promise<void> };

function bell(): Bell {
  let next = Promise.withResolvers<boolean>();
  const res: Bell = {
    ring: (): void => {
      next.resolve(true);
      next = Promise.withResolvers<boolean>();
    },
    until: async (done): Promise<void> => {
      while (!done()) {
        await next.promise;
      }
    },
  };
  return res;
}

function reply(res: ServerResponse, { status, body, headers }: Reply): void {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

// Each part is a chunk of its own in HTTP, so the client gets it on its own.
async function send(res: ServerResponse, data: Buffer, size = data.length): Promise<void> {
  for (let at = 0; at < data.length && !res.destroyed; at += size) {
    if (!res.write(data.subarray(at, at + size))) {
      await Promise.race([once(res, 'drain'), once(res, 'close')]);
    }
  }
}

function all(events: readonly string[]): Buffer {
  return Buffer.from(events.join(''));
}

async function stream(
  res: ServerResponse,
  answer: Answer,
  { body, close }: Written,
  late: Dialect['late'],
): Promise<void> {
  const { cut, bytes, headers } = answer;
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', ...headers });
  await send(res, all(body), bytes);
  if (cut === undefined) {
    await send(res, all(close), bytes);
    res.end();
  } else if (cut === 'drop' || cut === 'close') {
    const [half = ''] = close;
    const part = Buffer.from(half.slice(0, half.length / 2));
    if (cut === 'close') {
      res.end(part);
    } else {
      res.write(part, () => {
        res.destroy();
      });
    }
  } else if (cut !== 'hold') {
    res.end(late(cut));
  }
}

function pick(script: Script, req: Received, at: number): Answer {
  const answer = typeof script === 'function' ? script(req, at) : script[at];
  need(answer !== undefined, `The script has no answer ${at}`);
  return answer;
}

async function read(req: IncomingMessage): Promise<Received> {
  const body = parse(await text(req));
  return { path: req.url ?? '', headers: req.headers, body: isjson(body) ? body : {} };
}

const started = { servers: 0 };

// Ids are never the same on two servers, as in the real world.
function memory(): Seen {
  started.servers += 1;
  let count = started.servers * 1000;
  const seen: Seen = {
    id: (prefix): string => {
      count += 1;
      return `${prefix}${count}`;
    },
    kept: new Map(),
  };
  return seen;
}

/**
 * Starts a provider on a free port of this machine.
 *
 * @param api - Which provider it is.
 * @param script - What it answers.
 * @returns The server. Close it after the test.
 */
export async function serve(api: Api, script: Script): Promise<Server> {
  const dialect = dialects[api];
  const requests: Received[] = [];
  const refused: string[] = [];
  const { ring, until } = bell();
  const seen = memory();
  const count = { answers: 0, left: 0 };

  async function answer(from: IncomingMessage, res: ServerResponse): Promise<void> {
    const req = await read(from);
    requests.push(req);
    res.once('close', () => {
      count.left += res.writableFinished ? 0 : 1;
      ring();
    });
    ring();
    try {
      need(from.method === 'POST' && dialect.fits(req.path), `Unknown path ${req.path}`, {
        status: 404,
      });
      dialect.check(req, seen);
      const at = count.answers;
      count.answers += 1;
      const next = pick(script, req, at);
      if (next.fail === undefined) {
        await stream(res, next, dialect.write(next, req, seen), dialect.late);
      } else {
        const error = dialect.fail(next.fail);
        reply(res, { ...error, headers: { ...error.headers, ...next.headers } });
      }
    } catch (error) {
      const why = error instanceof RefusedError ? error : new RefusedError(String(error));
      refused.push(why.message);
      reply(res, dialect.refuse(why));
    }
  }

  const server = createServer((req, res) => {
    void answer(req, res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  const port = typeof address === 'object' ? (address?.port ?? 0) : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    refused,
    arrived: async (total) => until(() => requests.length >= total),
    left: async () => until(() => count.left > 0),
    close: async () => {
      server.close();
      server.closeAllConnections();
      await once(server, 'close');
    },
  };
}

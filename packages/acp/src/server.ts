import { randomUUIDv7 } from 'node:crypto';
import path from 'node:path';
import type { App, Talkers, Tools } from '@lyen/core';
import { createBook } from '#src/book';
import type { Book, Listed } from '#src/book';
import { oldof, saidof, textblock } from '#src/content';
import { isdata, list, text } from '#src/data';
import type { Data } from '#src/data';
import { FaultError } from '#src/fault';
import { lines, pen } from '#src/line';
import type {
  Connection,
  Own,
  Runner,
  Server,
  ServerOptions,
  Session,
  Settings,
} from '#src/options';
import { createPeer } from '#src/peer';
import type { Act, Peer } from '#src/peer';
import { replay } from '#src/show';
import { asked, leave, turn } from '#src/turn';
import type { Desk, Open } from '#src/turn';

const cfg = {
  version: 1,
  max: 10_000_000,
  page: 50,
  files: ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf'],
} as const;

/** One editor that is connected. */
type Room = {
  readonly desk: Desk;
  readonly book: Book;
  readonly sessions: Map<string, Open>;
  ready: boolean;
};

function wrong(why: string): FaultError {
  return new FaultError('params', why);
}

function missing(sessionId: string): FaultError {
  return new FaultError('missing', 'There is no such session', { sessionId });
}

function idof(params: Data): string {
  const id = text(params, 'sessionId');
  if (id === undefined) {
    throw wrong('A `sessionId` is required');
  }
  return id;
}

function folderof(params: Data): string {
  const cwd = text(params, 'cwd');
  if (cwd === undefined || !path.isAbsolute(cwd)) {
    throw wrong('`cwd` must be an absolute path');
  }
  return cwd;
}

function activate(room: Room, peer: Peer, id: string, params: Data): Open {
  const { desk, book, sessions } = room;
  const servers = list(params, 'mcpServers').filter((item) => isdata(item));
  const open: Open = { desk, peer, book, session: { id, cwd: folderof(params), servers } };
  sessions.set(id, open);
  return open;
}

type Method = (room: Room, params: Data, peer: Peer) => Promise<unknown>;

const hello: Method = async (room) => {
  const { name, version = '1.0.0', files, id } = room.desk.opts;
  room.ready = true;
  return {
    protocolVersion: cfg.version,
    agentInfo: { name: id, title: name, version },
    agentCapabilities: {
      loadSession: true,
      promptCapabilities: {
        image: files.some((type) => type.startsWith('image/')),
        audio: false,
        embeddedContext: true,
      },
      mcpCapabilities: { http: false, sse: false },
      sessionCapabilities: { list: {}, resume: {}, close: {} },
    },
    authMethods: [],
  };
};

const create: Method = async (room, params, peer) => {
  const { session } = activate(room, peer, randomUUIDv7(), params);
  await room.book.set(session.id, { cwd: session.cwd, time: Date.now() });
  return { sessionId: session.id };
};

// Opens an old session. A request that was cut off when the editor went away is not finished:
// nobody would see what it does.
const resume: Method = async (room, params, peer) => {
  const { desk, book, sessions } = room;
  const id = idof(params);
  const entry = await book.get(id);
  if (!entry) {
    throw missing(id);
  }
  if (folderof(params) !== entry.cwd) {
    throw wrong('`cwd` must be the folder of the session');
  }
  const before = sessions.get(id);
  if (before) {
    before.turn?.abort();
  } else if (entry.run !== undefined && !entry.question) {
    await leave(desk, entry.run);
  }
  activate(room, peer, id, params);
  return {};
};

const load: Method = async (room, params, peer) => {
  const res = await resume(room, params, peer);
  const { desk, book } = room;
  const sessionId = idof(params);
  const messages = await desk.opts.memory.read(book.talk(sessionId).thread);
  const sight = {
    look: desk.opts.look,
    update: (update: Data): void => {
      peer.notify('session/update', { sessionId, update });
    },
  };
  replay(
    sight,
    messages.flatMap((message) => oldof(message)),
  );
  const entry = await book.get(sessionId);
  if (entry?.question) {
    const content = textblock(asked(entry.question.value));
    sight.update({ sessionUpdate: 'agent_message_chunk', content });
  }
  return res;
};

const prompt: Method = async ({ desk, sessions }, params) => {
  const id = idof(params);
  const open = sessions.get(id);
  if (!open) {
    throw missing(id);
  }
  if (open.turn) {
    throw new FaultError('request', 'The session still works on the last message');
  }
  const said = saidof(params, desk.opts.files);
  const active = new AbortController();
  open.turn = active;
  try {
    return { stopReason: await turn(open, said, active.signal) };
  } finally {
    open.turn = undefined;
  }
};

const close: Method = async ({ sessions }, params) => {
  const id = idof(params);
  const open = sessions.get(id);
  sessions.delete(id);
  open?.turn?.abort();
  return {};
};

function cursorof(params: Data): number {
  const cursor = text(params, 'cursor');
  const at = cursor === undefined ? 0 : Number(cursor);
  if (!Number.isSafeInteger(at) || at < 0) {
    throw wrong('This is not a `cursor` of an earlier answer');
  }
  return at;
}

function infoof({ id, cwd, title, time }: Listed): Data {
  const updatedAt = new Date(time).toISOString();
  return { sessionId: id, cwd, updatedAt, ...(title !== undefined && { title }) };
}

const every: Method = async ({ book }, params) => {
  const at = cursorof(params);
  const cwd = text(params, 'cwd');
  const all = await book.all();
  const fit = all.filter((entry) => cwd === undefined || entry.cwd === cwd);
  const next = at + cfg.page;
  return {
    sessions: fit.slice(at, next).map((entry) => infoof(entry)),
    ...(fit.length > next && { nextCursor: String(next) }),
  };
};

const methods: ReadonlyMap<string, Method> = new Map([
  ['initialize', hello],
  ['session/new', create],
  ['session/load', load],
  ['session/resume', resume],
  ['session/prompt', prompt],
  ['session/close', close],
  ['session/list', every],
]);

async function request(room: Room, method: string, params: Data, peer: Peer): Promise<unknown> {
  if (!room.ready && method !== 'initialize') {
    throw new FaultError('request', 'Send `initialize` first');
  }
  const act = methods.get(method);
  if (!act) {
    throw new FaultError('method', 'Method not found');
  }
  return act(room, params, peer);
}

async function serve(desk: Desk, connection: Connection): Promise<void> {
  const { input, output, signal, user = 'local' } = connection;
  const { store, id, log, max } = desk.opts;
  const over = new AbortController();
  const ends = AbortSignal.any([over.signal, ...(signal ? [signal] : [])]);
  const room: Room = { desk, book: createBook(store, id, user), sessions: new Map(), ready: false };
  const out = pen(output, ends);
  const peer = createPeer(out, log);
  const act: Act = {
    request: async (method, params) => request(room, method, params, peer),
    notice: (method, params): void => {
      if (method === 'session/cancel') {
        room.sessions.get(text(params, 'sessionId') ?? '')?.turn?.abort();
      }
    },
  };
  // An editor that is gone must not end the program.
  function broke(error?: unknown): void {
    log.warn({ err: error }, 'The editor does not read any more');
    over.abort();
  }
  output.on('error', broke);
  output.on('close', broke);
  try {
    for await (const line of lines(input, max, ends)) {
      peer.take(line, act);
    }
  } finally {
    for (const open of room.sessions.values()) {
      open.turn?.abort();
    }
    await peer.idle();
    await out.flush();
    output.off('error', broke);
    output.off('close', broke);
  }
}

/**
 * Lets people use an agent of your app in an editor that speaks version 1 of the Agent Client
 * Protocol, such as Zed. The editor starts your program and talks to it over its input and output.
 * They see the text of the agent and its tools while it works, and approve tools there.
 *
 * It starts nothing. The app needs a worker, and the agent a memory.
 *
 * @param app - The running app.
 * @param agent - The key of the agent.
 * @param opts - What editors see, and where sessions are kept.
 * @returns The server.
 *
 * @example
 * ```ts
 * const server = createServer(app, 'coder', {
 *   id: 'coder',
 *   name: 'Coder',
 *   description: 'Works on the code',
 *   store,
 *   memory,
 *   log: pino(pino.destination(2)),
 *   context: ({ cwd }) => ({ cwd }),
 * });
 * const worker = app.work();
 * await server.serve({ input: process.stdin, output: process.stdout });
 * await worker.stop();
 * ```
 */
export function createServer<TTools extends Tools<never>, TContext, TName extends Talkers<TTools>>(
  app: App<TTools, TContext>,
  agent: TName,
  opts: ServerOptions<Own<TContext, TTools[TName]>>,
): Server;
export function createServer(
  app: Runner,
  agent: string,
  opts: Settings & { readonly context?: (session: Session) => unknown },
): Server {
  const { files = cfg.files, max = cfg.max, context, log } = opts;
  const own = { ...opts, files, max, log: log.child({ acp: opts.id }) };
  const desk: Desk = { app, agent, opts: own, context };
  return { serve: async (connection) => serve(desk, connection) };
}

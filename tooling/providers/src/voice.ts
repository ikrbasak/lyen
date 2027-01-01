import { once } from 'node:events';
import { createServer } from 'node:http';
import type { Server as Http, IncomingMessage, ServerResponse } from 'node:http';
import { buffer } from 'node:stream/consumers';
import { WebSocketServer } from 'ws';
import { form } from '#src/form';
import type { Field } from '#src/form';
import { RefusedError, isjson, known, need, parse, words } from '#src/json';
import { fail, refuse } from '#src/openai';
import { session } from '#src/realtime/session';
import type { Session } from '#src/realtime/session';
import { create } from '#src/realtime/state';
import type { Spoken } from '#src/realtime/state';
import type { Reply, Trouble } from '#src/types';

// The parts of OpenAI that have to do with sound, as these pages describe them:
// https://developers.openai.com/api/reference/resources/audio/subresources/speech/methods/create
// https://developers.openai.com/api/reference/resources/audio/subresources/transcriptions/methods/create
// https://developers.openai.com/api/docs/guides/realtime-websocket

export type VoiceScript = {
  /** What is heard in each recording or turn, in order. `undefined` cannot be understood. */
  readonly hears?: readonly (string | undefined)[];
  /** What the model says in a live session, in order. */
  readonly answers?: readonly Spoken[];
  /** Answers all requests over HTTP with an error. */
  readonly fail?: Trouble;
};

/** What was sent over HTTP. */
export type Asked = {
  readonly path: string;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly file?: Field;
};

export type VoiceServer = {
  /** Its address, without a path. */
  readonly url: string;
  readonly requests: readonly Asked[];
  /** What it told clients that sent something wrong, also in sessions. */
  readonly refused: () => readonly string[];
  /** The sessions so far. */
  readonly sessions: readonly Session[];
  /** Breaks all connections. */
  readonly drop: () => void;
  readonly close: () => Promise<void>;
};

const cfg = {
  text: 4096,
  speed: { least: 0.25, most: 4 },
  file: 25_000_000,
} as const;

const formats: ReadonlySet<unknown> = new Set(['mp3', 'opus', 'aac', 'flac', 'wav', 'pcm']);
const files: ReadonlySet<unknown> = new Set('flac mp3 mp4 mpeg mpga m4a ogg wav webm'.split(' '));

function keyed({ headers }: IncomingMessage): boolean {
  return /^Bearer .+/u.test(String(headers.authorization));
}

function speech(body: unknown): Asked['fields'] {
  need(isjson(body), 'We could not parse the JSON body of your request.');
  known(body, [
    'model',
    'input',
    'voice',
    'instructions',
    'response_format',
    'speed',
    'stream_format',
  ]);
  words(body.model, 'model');
  words(body.voice, 'voice');
  const { length } = words(body.input, 'input');
  need(length > 0 && length <= cfg.text, "Invalid 'input': string too long.", { at: 'input' });
  const { speed = 1, response_format: format = 'mp3' } = body;
  const { least, most } = cfg.speed;
  need(Number(speed) >= least && Number(speed) <= most, "Invalid 'speed'.", { at: 'speed' });
  need(formats.has(format), "Invalid 'response_format'.", { at: 'response_format' });
  return body;
}

function transcription(type: string, body: Buffer): Omit<Asked, 'path'> {
  const all = form(type, body);
  const file = all.find(({ name }) => name === 'file');
  need(file?.file !== undefined, "Missing required parameter: 'file'.", { at: 'file' });
  need(file.data.length <= cfg.file, 'Maximum content size limit exceeded.', { status: 413 });
  const end = file.file.split('.').at(-1);
  const raw = end === 'wav' && file.data.toString('latin1', 0, 'RIFF'.length) !== 'RIFF';
  need(files.has(end) && !raw, 'Invalid file format.', { at: 'file' });
  const rest = all.filter((field) => field !== file);
  const fields = Object.fromEntries(rest.map(({ name, data }) => [name, data.toString()]));
  words(fields.model, 'model');
  return { fields, file };
}

// Two keys in one handshake are refused, and so is a session of no kind.
function welcome(req: IncomingMessage): boolean {
  const names = req.headers['sec-websocket-protocol'] ?? '';
  const token = /openai-insecure-api-key\..+/u.test(names);
  const { pathname, searchParams: query } = new URL(req.url ?? '', 'http://localhost');
  const meant = query.has('model') !== (query.get('intent') === 'transcription');
  return pathname === '/v1/realtime' && token !== keyed(req) && meant;
}

type Shared = {
  readonly script: VoiceScript;
  readonly hears: (string | undefined)[];
  readonly requests: Asked[];
  readonly sessions: Session[];
};

async function handle(shared: Shared, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await buffer(req);
  const { url: path = '', headers } = req;
  need(keyed(req), "You didn't provide an API key.", { status: 401 });
  if (path === '/v1/audio/speech') {
    const fields = speech(parse(body.toString()));
    shared.requests.push({ path, fields });
    res.writeHead(200, { 'content-type': 'audio/mpeg' });
    res.end(`sound of ${words(fields.input, 'input')}`);
    return;
  }
  need(path === '/v1/audio/transcriptions', `Unknown path ${path}`, { status: 404 });
  shared.requests.push({ path, ...transcription(String(headers['content-type']), body) });
  const text = shared.hears.shift();
  need(text !== undefined, 'The audio could not be understood.');
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ text }));
}

function live(server: Http, { script, hears, sessions }: Shared): WebSocketServer {
  const sockets = new WebSocketServer({
    server,
    handleProtocols: (names) => (names.has('realtime') ? 'realtime' : false),
    verifyClient: ({ req }: { readonly req: IncomingMessage }) => welcome(req),
  });
  sockets.on('connection', (socket, { url = '' }) => {
    const intent = url.includes('intent=transcription') ? 'transcription' : 'realtime';
    const state = create(hears, script.answers ?? [], (event) => {
      socket.send(JSON.stringify(event));
    });
    const one = session(intent, state);
    sessions.push(one);
    socket.on('message', (data) => {
      one.take(Buffer.isBuffer(data) ? data.toString() : '');
    });
  });
  return sockets;
}

function wrong(res: ServerResponse, { status, body }: Reply): void {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
}

/**
 * Starts the parts of OpenAI that have to do with sound on a free port of this machine. In a live
 * session, sound that is not silence is taken for speech, and silence for its end.
 *
 * @param script - What it hears and says.
 * @returns The server. Close it after the test.
 */
export async function serveVoice(script: VoiceScript = {}): Promise<VoiceServer> {
  const refused: string[] = [];
  const shared: Shared = { script, hears: [...(script.hears ?? [])], requests: [], sessions: [] };

  async function answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (script.fail) {
      await buffer(req);
      wrong(res, fail(script.fail));
      return;
    }
    try {
      await handle(shared, req, res);
    } catch (error) {
      const why = error instanceof RefusedError ? error : new RefusedError(String(error));
      refused.push(why.message);
      wrong(res, refuse(why));
    }
  }

  const server = createServer((req, res) => {
    void answer(req, res);
  });
  const sockets = live(server, shared);
  function drop(): void {
    for (const socket of sockets.clients) {
      socket.terminate();
    }
  }
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  const port = typeof address === 'object' ? (address?.port ?? 0) : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    requests: shared.requests,
    refused: () => [...refused, ...shared.sessions.flatMap((one) => one.refused)],
    sessions: shared.sessions,
    drop,
    close: async () => {
      drop();
      sockets.close();
      server.close();
      server.closeAllConnections();
      await once(server, 'close');
    },
  };
}

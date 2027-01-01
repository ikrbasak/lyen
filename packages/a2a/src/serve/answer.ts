import type { Logger } from '@lyen/core';
import { parse } from '#src/data';
import type { Data } from '#src/data';
import { drain } from '#src/drain';
import type { Call, Desk } from '#src/serve/desk';
import { FaultError, errorof } from '#src/serve/fault';
import { flows, methods } from '#src/serve/methods';
import type { Flow } from '#src/serve/methods';
import { askedof } from '#src/serve/params';
import type { Asked } from '#src/serve/params';
import { header, version } from '#src/wire';

const cfg = { beat: 15_000, status: { method: 405, large: 413, media: 415 } } as const;

type Id = Asked['id'] | undefined;

// What the protocol wants as the id of a request that could not be read.
const nothing: unknown = JSON.parse('null');

function reply(id: Id, body: Data): Data {
  return { jsonrpc: '2.0', id: id ?? nothing, ...body };
}

function failed(log: Logger, error: unknown): FaultError {
  if (error instanceof FaultError) {
    return error;
  }
  log.error({ err: error }, 'An A2A request failed');
  return new FaultError('internal', 'Internal error');
}

// Sends each update as an event. A comment now and then keeps proxies from closing the connection
// while the agent thinks.
function events(
  id: Id,
  updates: AsyncGenerator<Data, void>,
  { log, stop }: { readonly log: Logger; readonly stop: AbortController },
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const state: { timer?: NodeJS.Timeout } = {};
  function write(body: Data): Uint8Array {
    const text = JSON.stringify(reply(id, body));
    return encoder.encode(`data: ${text}\n\n`);
  }
  return new ReadableStream<Uint8Array>({
    start: (out): void => {
      state.timer = setInterval(() => {
        if ((out.desiredSize ?? 0) > 0) {
          out.enqueue(encoder.encode(': \n\n'));
        }
      }, cfg.beat).unref();
    },
    pull: async (out): Promise<void> => {
      try {
        const { done, value } = await updates.next();
        if (done !== true) {
          out.enqueue(write({ result: value }));
          return;
        }
      } catch (error) {
        if (!stop.signal.aborted) {
          const fault = failed(log, error);
          out.enqueue(write({ error: errorof(fault) }));
        }
      }
      clearInterval(state.timer);
      out.close();
    },
    cancel: (): void => {
      clearInterval(state.timer);
      stop.abort();
    },
  });
}

// Which version the caller speaks. One that does not say speaks 0.3.
function versionof(request: Request): string {
  const own = request.headers.get(header) ?? '';
  const query = new URL(request.url).searchParams;
  const named = [...query].find(([key]) => key.toLowerCase() === header)?.[1];
  return own === '' ? (named ?? '') : own;
}

function check(request: Request): void {
  const [major = '', minor = ''] = versionof(request).split('.');
  if (`${major}.${minor}` !== version) {
    throw new FaultError('version', `Only version ${version} of the protocol is supported`);
  }
}

// What a browser may send without asking first is refused, so that no web page can use the sign-in
// of its visitor.
function refused({ method, headers }: Request): Response | undefined {
  if (method !== 'POST') {
    const allow = { headers: { allow: 'POST' } };
    return new Response(undefined, { status: cfg.status.method, ...allow });
  }
  const [type = ''] = (headers.get('content-type') ?? '').toLowerCase().split(';');
  const json = ['application/json', 'application/a2a+json'].includes(type.trim());
  return json ? undefined : new Response(undefined, { status: cfg.status.media });
}

class LargeError extends Error {
  override readonly name = 'LargeError';
}

async function read(body: Request['body'], max: number): Promise<unknown> {
  const value = parse(await drain(body, { max, error: () => new LargeError() }));
  if (value === undefined) {
    throw new FaultError('json', 'Invalid JSON payload');
  }
  return value;
}

async function streamed(
  desk: Desk,
  call: Call,
  { id, params }: Asked,
  flow: Flow,
): Promise<Response> {
  const stop = new AbortController();
  const signal = AbortSignal.any([call.signal, stop.signal]);
  const updates = await flow(desk, { ...call, signal }, params);
  return new Response(events(id, updates, { log: desk.opts.log, stop }), {
    headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' },
  });
}

async function act(desk: Desk, call: Call, asked: Asked): Promise<Response> {
  const { id, method, params } = asked;
  const flow = flows.get(method);
  if (flow) {
    return streamed(desk, call, asked, flow);
  }
  const once = methods.get(method);
  if (!once) {
    throw new FaultError('method', 'Method not found');
  }
  const result = await once(desk, call, params);
  return Response.json(reply(id, { result }));
}

// Answers a request. What goes wrong is part of the response.
export async function answer(
  desk: Desk,
  request: Request,
  visit: Pick<Call, 'caller' | 'context'>,
): Promise<Response> {
  const { log, max } = desk.opts;
  const no = refused(request);
  if (no) {
    return no;
  }
  const seen: { id?: Asked['id'] } = {};
  try {
    const asked = askedof(await read(request.body, max));
    seen.id = asked.id;
    check(request);
    return await act(desk, { ...visit, signal: request.signal }, asked);
  } catch (error) {
    if (error instanceof LargeError) {
      return new Response(undefined, { status: cfg.status.large });
    }
    const fault = errorof(failed(log, error));
    return Response.json(reply(seen.id, { error: fault }));
  }
}

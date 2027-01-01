import { ConnectionError, RemoteError, broken } from '#src/client/error';
import type { ClientOptions } from '#src/client/options';
import { header, version } from '#src/wire';

const cfg = {
  timeout: 60_000,
  ok: { from: 200, to: 300 },
  client: 400,
  server: 500,
  many: 429,
  signin: 401,
  forbidden: 403,
} as const;

/** One request, before the headers of the user are added. */
export type Letter = {
  readonly url: string;
  readonly body?: string;
  readonly signal: AbortSignal;
};

// Ends the request of an answer that nobody reads.
async function drop({ body }: Response): Promise<void> {
  await Promise.allSettled([body?.cancel()]);
}

function reasonof({ status }: Response): 'offline' | 'unauthorized' | 'invalid' | undefined {
  if (status === cfg.signin || status === cfg.forbidden) {
    return 'unauthorized';
  }
  if (status >= cfg.server || status === cfg.many) {
    return 'offline';
  }
  // Refused requests can have an error of JSON-RPC in their body. A redirect is never followed,
  // because it would take the credentials along.
  const fine = (status >= cfg.ok.from && status < cfg.ok.to) || status >= cfg.client;
  return fine ? undefined : 'invalid';
}

export async function open(opts: ClientOptions, { url, body, signal }: Letter): Promise<Response> {
  const { id, headers = {}, fetch: send = fetch } = opts;
  const own = typeof headers === 'function' ? await headers() : headers;
  const all = new Headers(own);
  all.set(header, version);
  all.set('accept', 'application/json, text/event-stream');
  if (body !== undefined) {
    all.set('content-type', 'application/json');
  }
  const method = body === undefined ? 'GET' : 'POST';
  const response = await send(url, {
    method,
    headers: all,
    redirect: 'manual',
    signal,
    ...(body !== undefined && { body }),
  });
  const reason = reasonof(response);
  if (reason) {
    await drop(response);
    throw new ConnectionError(id, reason, { cause: new Error(`It answered ${response.status}`) });
  }
  return response;
}

export function mediaof(response: Response): string {
  const [type = ''] = (response.headers.get('content-type') ?? '').toLowerCase().split(';');
  return type.trim();
}

/** A time limit that starts again with each sign of life. */
export type Watch = {
  readonly signal: AbortSignal;
  readonly touch: () => void;
  readonly stop: () => void;
  /** Turns what went wrong into an error for the user. */
  readonly explain: (error: unknown) => unknown;
};

export function watch({ id, timeout = cfg.timeout }: ClientOptions, signal?: AbortSignal): Watch {
  const late = new AbortController();
  const timer = setTimeout(() => {
    late.abort();
  }, timeout);
  return {
    signal: AbortSignal.any([late.signal, ...(signal ? [signal] : [])]),
    touch: (): void => {
      timer.refresh();
    },
    stop: (): void => {
      clearTimeout(timer);
    },
    explain: (error): unknown => {
      if (signal?.aborted === true) {
        return signal.reason;
      }
      if (error instanceof ConnectionError || error instanceof RemoteError) {
        return error;
      }
      const reason = late.signal.aborted ? 'timeout' : 'offline';
      return new ConnectionError(id, reason, { cause: error });
    },
  };
}

export function large(id: string, max: number): () => Error {
  return () => broken(id, `An answer has more than ${max} bytes`);
}

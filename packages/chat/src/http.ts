import { timingSafeEqual } from 'node:crypto';
import { parse } from '#src/data';
import { PlatformError, RequestError } from '#src/error';

const cfg = {
  max: { request: 1_000_000, response: 5_000_000 },
  timeout: 15_000,
  second: 1000,
  age: 300,
  status: { bad: 400, method: 405, old: 401, large: 413, ok: 200, redirect: 300, server: 500 },
} as const;

/** The part of `fetch` that is used, so that a test can pass its own. */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** The most that is read of a body, and what to throw if there is more. */
type Limit = { readonly max: number; readonly error: () => Error };

// Reads a body, and stops as soon as it is too long.
async function drain(
  body: ReadableStream<Uint8Array> | null,
  { max, error }: Limit,
): Promise<Buffer> {
  const parts: Uint8Array[] = [];
  let count = 0;
  for await (const chunk of body ?? []) {
    count += chunk.byteLength;
    if (count > max) {
      throw error();
    }
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}

// The raw body of a request, on which signatures are made.
export async function raw(request: Request, max: number = cfg.max.request): Promise<string> {
  if (request.method !== 'POST') {
    throw new RequestError(cfg.status.method, 'Only POST is answered');
  }
  const error = (): Error => new RequestError(cfg.status.large, 'The request is too long');
  const bytes = await drain(request.body, { max, error });
  return bytes.toString('utf8');
}

export function unreadable(): RequestError {
  return new RequestError(cfg.status.bad, 'The request cannot be read');
}

export function unsigned(): RequestError {
  return new RequestError(cfg.status.old, 'The request is not signed, or not by the platform');
}

// Whether a time in seconds is not more than five minutes away, so that an old request that someone
// recorded is of no use.
export function recent(seconds: string): boolean {
  return (
    /^\d{1,12}$/u.test(seconds) && Math.abs(Date.now() / cfg.second - Number(seconds)) <= cfg.age
  );
}

// Compares two secrets in a time that does not tell how much of them is the same.
export function same(one: string, two: string): boolean {
  const [left, right] = [Buffer.from(one), Buffer.from(two)];
  return left.byteLength === right.byteLength && timingSafeEqual(left, right);
}

// An empty secret would let anyone sign a request, and a missing variable is easily overlooked.
export function given(platform: string, values: Readonly<Record<string, string>>): void {
  for (const [name, value] of Object.entries(values)) {
    // A caller without types can pass anything.
    if (typeof value !== 'string' || value === '') {
      throw new TypeError(`${platform} needs a ${name}`);
    }
  }
}

/** What a platform answered. */
export type Answer = {
  readonly status: number;
  readonly headers: Headers;
  /** The body, if it is JSON. */
  readonly data: unknown;
};

/** One request to a platform. */
export type Ask = {
  readonly fetch: Fetch;
  readonly url: string;
  readonly init: RequestInit;
  readonly signal: AbortSignal;
};

async function reach<TData>(
  { fetch, url, init, signal }: Ask,
  read: (response: Response) => Promise<TData>,
): Promise<TData> {
  const late = AbortSignal.timeout(cfg.timeout);
  try {
    const ends = AbortSignal.any([signal, late]);
    // An address that the platform redirects to is not followed, because it would get the token.
    return await read(await fetch(url, { ...init, redirect: 'manual', signal: ends }));
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof PlatformError) {
      throw error;
    }
    // The cause of a failed `fetch` can hold the address, which has the token on some platforms.
    throw new PlatformError('offline', late.aborted ? 'timeout' : 'unreachable');
  }
}

function endless(): Error {
  return new PlatformError('offline', 'answer too long');
}

export async function ask(call: Ask): Promise<Answer> {
  return reach(call, async (response) => {
    const { status, headers } = response;
    const bytes = await drain(response.body, { max: cfg.max.response, error: endless });
    if (status >= cfg.status.server) {
      throw new PlatformError('offline', `status ${status}`);
    }
    return { status, headers, data: parse(bytes.toString('utf8')) };
  });
}

// Downloads a file, but no page that says that one must log in.
export async function download(call: Ask, max: number): Promise<Uint8Array> {
  return reach(call, async (response) => {
    const { status, headers, body } = response;
    const page = headers.get('content-type')?.startsWith('text/html') === true;
    if (status < cfg.status.ok || status >= cfg.status.redirect || page) {
      await body?.cancel();
      throw new PlatformError('refused', page ? 'a page instead of a file' : `status ${status}`);
    }
    return drain(body, { max, error: () => new PlatformError('refused', 'file too large') });
  });
}

// How long to wait, from a header or a field in seconds. At least a second, if nobody says.
export function pause(seconds: string | null | undefined): number {
  const value = Number(seconds ?? '');
  return Number.isFinite(value) && value > 0 ? Math.ceil(value * cfg.second) : cfg.second;
}

// Whether an address is on one of the hosts, compared whole.
export function on(url: string | undefined, hosts: readonly string[]): boolean {
  if (url === undefined || !URL.canParse(url)) {
    return false;
  }
  return hosts.includes(new URL(url).origin);
}

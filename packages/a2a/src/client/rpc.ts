import { randomUUIDv7 } from 'node:crypto';
import { RemoteError, broken } from '#src/client/error';
import { large, mediaof, open, watch } from '#src/client/http';
import type { Watch } from '#src/client/http';
import type { ClientOptions } from '#src/client/options';
import { isdata, parse, part } from '#src/data';
import type { Data } from '#src/data';
import { drain, sse } from '#src/drain';
import type { Limit } from '#src/drain';

const cfg = { max: 10_485_760, words: 1000, stream: 'text/event-stream' } as const;

/** Where an agent takes requests. */
export type Endpoint = { readonly url: string; readonly tenant?: string };

/** One call of a method. */
export type Call = {
  readonly method: string;
  readonly params: Data;
  readonly signal?: AbortSignal | undefined;
};

export function limitof({ id, max = cfg.max }: ClientOptions): Limit {
  return { max, error: large(id, max) };
}

// The result of an answer. What an agent refuses becomes an error.
function resultof(id: string, body: string): Data {
  const value = parse(body);
  const error = part(value, 'error');
  if (error) {
    const { code, message } = error;
    const words = typeof message === 'string' ? message.slice(0, cfg.words) : 'no reason';
    throw new RemoteError(id, `The agent "${id}" refused: ${words}`, {
      code: typeof code === 'number' ? code : undefined,
    });
  }
  const result = part(value, 'result');
  if (!isdata(value) || value.jsonrpc !== '2.0' || !result) {
    throw broken(id, 'An answer is not one of JSON-RPC 2.0');
  }
  return result;
}

async function ask(
  opts: ClientOptions,
  { url, tenant }: Endpoint,
  { method, params }: Call,
  signal: AbortSignal,
): Promise<Response> {
  const all = { ...params, ...(tenant !== undefined && { tenant }) };
  const body = JSON.stringify({ jsonrpc: '2.0', id: randomUUIDv7(), method, params: all });
  return open(opts, { url, body, signal });
}

export async function call(opts: ClientOptions, to: Endpoint, what: Call): Promise<Data> {
  const time = watch(opts, what.signal);
  try {
    const response = await ask(opts, to, what, time.signal);
    return resultof(opts.id, await drain(response.body, limitof(opts)));
  } catch (error) {
    throw time.explain(error);
  } finally {
    time.stop();
  }
}

async function* results(
  opts: ClientOptions,
  response: Response,
  time: Watch,
): AsyncGenerator<Data, void> {
  const { id } = opts;
  try {
    if (mediaof(response) !== cfg.stream || !response.body) {
      // An error, or an agent that answers all at once.
      yield resultof(id, await drain(response.body, limitof(opts)));
      return;
    }
    for await (const data of sse(response.body, limitof(opts), time.touch)) {
      yield resultof(id, data);
    }
  } catch (error) {
    throw time.explain(error);
  } finally {
    time.stop();
  }
}

// Calls a method that goes on answering. End the iteration to close the connection.
export async function stream(
  opts: ClientOptions,
  to: Endpoint,
  what: Call,
): Promise<AsyncGenerator<Data, void>> {
  const time = watch(opts, what.signal);
  try {
    return results(opts, await ask(opts, to, what, time.signal), time);
  } catch (error) {
    time.stop();
    throw time.explain(error);
  }
}

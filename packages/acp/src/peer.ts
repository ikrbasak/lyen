import type { Logger } from '@lyen/core';
import { isdata, parse } from '#src/data';
import type { Data } from '#src/data';
import { FaultError, errorof } from '#src/fault';
import type { Pen } from '#src/line';

/** The other side of a connection. */
export type Peer = {
  /** Takes one line of it. Does not wait for the work that it asks for. */
  readonly take: (line: string | undefined, act: Act) => void;
  readonly notify: (method: string, params: Data) => void;
  /** Asks it for something. Rejects if it answers with an error, or if `signal` aborts. */
  readonly ask: (method: string, params: Data, signal: AbortSignal) => Promise<unknown>;
  /** Resolves when every request from the other side has an answer. */
  readonly idle: () => Promise<void>;
};

/** What this side does for the other one. */
export type Act = {
  readonly request: (method: string, params: Data) => Promise<unknown>;
  readonly notice: (method: string, params: Data) => void;
};

type Id = string | number | undefined;

// What JSON-RPC wants as the id of a request that could not be read.
const nothing: unknown = JSON.parse('null');

function isid(value: unknown): value is string | number {
  return typeof value === 'string' || typeof value === 'number';
}

async function within<TData>(
  wait: PromiseWithResolvers<TData>,
  signal: AbortSignal,
): Promise<TData> {
  function leave(): void {
    wait.reject(signal.reason);
  }
  signal.addEventListener('abort', leave, { once: true });
  try {
    return await wait.promise;
  } finally {
    signal.removeEventListener('abort', leave);
  }
}

type Asked = Map<unknown, PromiseWithResolvers<unknown>>;

function settle(asked: Asked, { id, result, error }: Data): void {
  const wait = asked.get(id);
  asked.delete(id);
  if (error === undefined) {
    wait?.resolve(result);
  } else {
    wait?.reject(new Error('The editor refused', { cause: error }));
  }
}

export function createPeer({ write }: Pen, log: Logger): Peer {
  const asked: Asked = new Map();
  const open = new Set<Promise<void>>();
  const now = { count: 0 };

  function refuse(id: Id, error: unknown): void {
    const known = error instanceof FaultError;
    if (!known) {
      log.error({ err: error }, 'An ACP request failed');
    }
    const fault = known ? error : new FaultError('internal', 'Internal error');
    write({ jsonrpc: '2.0', id: id ?? nothing, error: errorof(fault) });
  }

  async function serve(id: string | number, work: () => Promise<unknown>): Promise<void> {
    try {
      const result = await work();
      write({ jsonrpc: '2.0', id, result });
    } catch (error) {
      refuse(id, error);
    }
  }

  async function track(work: Promise<void>): Promise<void> {
    open.add(work);
    await work;
    open.delete(work);
  }

  function take(line: string | undefined, act: Act): void {
    const message = line === undefined ? undefined : parse(line);
    if (message === undefined) {
      refuse(undefined, new FaultError('json', 'This is not JSON, or too long'));
      return;
    }
    const { jsonrpc, id, method, params = {} } = isdata(message) ? message : {};
    if (jsonrpc === '2.0' && typeof method === 'string' && isdata(params)) {
      if (isid(id)) {
        void track(serve(id, async () => act.request(method, params)));
      } else {
        act.notice(method, params);
      }
    } else if (isdata(message) && method === undefined && isid(id)) {
      settle(asked, message);
    } else {
      const own = isid(id) ? id : undefined;
      refuse(own, new FaultError('request', 'This is not a JSON-RPC 2.0 message'));
    }
  }

  const peer: Peer = {
    take,
    notify: (method, params): void => {
      write({ jsonrpc: '2.0', method, params });
    },
    ask: async (method, params, signal): Promise<unknown> => {
      const id = now.count;
      now.count += 1;
      const wait = Promise.withResolvers<unknown>();
      asked.set(id, wait);
      write({ jsonrpc: '2.0', id, method, params });
      try {
        return await within(wait, signal);
      } finally {
        asked.delete(id);
      }
    },
    idle: async (): Promise<void> => {
      await Promise.all(open);
    },
  };
  return peer;
}

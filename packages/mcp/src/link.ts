import type { Client } from '@modelcontextprotocol/client';
import { cfg, dialer, reason } from '#src/dial';
import { ConnectionError } from '#src/error';
import { forgotten, translate } from '#src/fault';
import type { ClientOptions } from '#src/options';

/** How each request is made. */
export type Sending = { readonly signal: AbortSignal; readonly timeout: number };

type Work<TData> = (client: Client, opts: Sending) => Promise<TData>;

type Using = {
  readonly signal?: AbortSignal | undefined;
  /** Whether it can be repeated, if the connection turns out to be gone. */
  readonly safe: boolean;
};

/** One connection, which opens when it is used, and again after it broke. */
export type Link = {
  /** Does one request. */
  use<TData>(work: Work<TData>, opts: Using): Promise<TData>;
  close(): Promise<void>;
};

// Lets one caller stop waiting for work that others may need too.
async function race<TData>(work: Promise<TData>, signal: AbortSignal): Promise<TData> {
  const { promise, reject } = Promise.withResolvers<never>();
  function stop(): void {
    reject(signal.reason);
  }
  signal.addEventListener('abort', stop, { once: true });
  try {
    signal.throwIfAborted();
    return await Promise.race([work, promise]);
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

type Line = { readonly client: Promise<Client> };

async function shut({ client }: Line): Promise<void> {
  const [res] = await Promise.allSettled([client]);
  if (res.status === 'fulfilled') {
    await res.value.close();
  }
}

type Holder = {
  /** The open connection, or a new one. */
  take(): Line;
  has(line: Line | undefined): boolean;
  /** Ends a connection, so that the next request opens another. */
  drop(line?: Line): void;
  close(): Promise<void>;
};

function hold(opts: ClientOptions): Holder {
  const dial = dialer(opts);
  const state: { now: Line | undefined; closed: boolean } = { now: undefined, closed: false };

  function drop(line = state.now): void {
    if (state.now === line) {
      state.now = undefined;
    }
    if (line) {
      void shut(line);
    }
  }

  async function watch(line: Line): Promise<void> {
    try {
      Object.assign(await line.client, {
        onclose: (): void => {
          drop(line);
        },
      });
    } catch {
      drop(line);
    }
  }

  const res: Holder = {
    take: () => {
      if (state.closed) {
        throw new ConnectionError(opts.id, 'closed');
      }
      if (!state.now) {
        state.now = { client: dial() };
        void watch(state.now);
      }
      return state.now;
    },
    has: (line) => line !== undefined && state.now === line,
    drop,
    close: async () => {
      const { now } = state;
      state.closed = true;
      state.now = undefined;
      if (now) {
        await shut(now);
      }
    },
  };
  return res;
}

/**
 * Prepares a connection. Nothing is opened yet.
 *
 * @param opts - The options of the client.
 * @returns The connection.
 */
export function connect(opts: ClientOptions): Link {
  const { id, timeout = cfg.timeout, server } = opts;
  const { idle = 'url' in server ? cfg.idle : 0 } = opts;
  const lines = hold(opts);
  const state: { active: number; last?: Line; timer?: ReturnType<typeof setTimeout> } = {
    active: 0,
  };

  async function once<TData>(
    work: Work<TData>,
    signal: AbortSignal,
    safe: boolean,
  ): Promise<TData> {
    const known = lines.has(state.last);
    const line = lines.take();
    state.last = line;
    try {
      const client = await race(line.client, signal);
      try {
        return await work(client, { signal, timeout });
      } catch (error) {
        throw reason(client, error);
      }
    } catch (error) {
      signal.throwIfAborted();
      const fault = translate(id, error);
      if (!(fault instanceof ConnectionError) || fault.reason === 'timeout') {
        throw fault;
      }
      lines.drop(line);
      // Only a connection from before can be outdated. A new one that fails would fail again.
      if (known && (safe || forgotten(error))) {
        return once(work, signal, safe);
      }
      throw fault;
    }
  }

  const res: Link = {
    use: async (work, { signal = new AbortController().signal, safe }) => {
      clearTimeout(state.timer);
      state.active += 1;
      try {
        return await once(work, signal, safe);
      } finally {
        state.active -= 1;
        if (state.active === 0 && idle > 0) {
          state.timer = setTimeout(() => {
            lines.drop();
          }, idle).unref();
        }
      }
    },
    close: async () => {
      clearTimeout(state.timer);
      await lines.close();
    },
  };
  return res;
}

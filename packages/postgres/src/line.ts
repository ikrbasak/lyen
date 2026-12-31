import type { Client, Pool } from '#src/pool';

/** One connection that hears the messages of some channels, and comes back when it is lost. */
export type Line = {
  listen(channel: string): Promise<void>;
  unlisten(channel: string): Promise<void>;
  close(): Promise<void>;
};

type Opened = { readonly client: Client; readonly drop: () => void };

const cfg = { check: 1000 } as const;

// `lost` is called once, unless the connection was dropped on purpose.
function watch(client: Client, lost: () => void): Opened {
  let open = true;
  function drop(): void {
    if (open) {
      open = false;
      client.release(true);
    }
  }
  function fail(): void {
    if (open) {
      drop();
      lost();
    }
  }
  client.on('error', fail);
  client.on('end', fail);
  return { client, drop };
}

// Runs one at a time, so that Postgres sees LISTEN and UNLISTEN in the order of the calls.
function createQueue() {
  let last: Promise<unknown> = Promise.resolve();
  return async (fn: () => Promise<void>): Promise<void> => {
    const before = last;
    const { promise, resolve } = Promise.withResolvers<boolean>();
    last = promise;
    await before;
    try {
      await fn();
    } finally {
      resolve(true);
    }
  };
}

export function createLine(pool: Pool, hear: (channel: string, payload: string) => void): Line {
  const channels = new Set<string>();
  const queue = createQueue();
  const state: { opened?: Opened | undefined; timer?: NodeJS.Timeout; closed: boolean } = {
    closed: false,
  };

  async function connect(): Promise<Client> {
    if (state.closed) {
      throw new Error('The events are closed');
    }
    if (state.opened) {
      return state.opened.client;
    }
    const client = await pool.connect();
    state.opened = watch(client, () => {
      state.opened = undefined;
    });
    client.on('notification', ({ channel, payload = '' }) => {
      hear(channel, payload);
    });
    for (const channel of channels) {
      await client.query(`LISTEN "${channel}"`);
    }
    return client;
  }

  async function check(): Promise<void> {
    if (state.opened || channels.size === 0) {
      return;
    }
    try {
      await queue(async () => {
        await connect();
      });
    } catch {
      // The next check tries again.
    }
  }

  const line: Line = {
    listen: async (channel) =>
      queue(async () => {
        const client = await connect();
        await client.query(`LISTEN "${channel}"`);
        channels.add(channel);
        state.timer ??= setInterval(() => {
          void check();
        }, cfg.check).unref();
      }),
    unlisten: async (channel) =>
      queue(async () => {
        channels.delete(channel);
        try {
          await state.opened?.client.query(`UNLISTEN "${channel}"`);
        } catch {
          // A lost connection has stopped listening anyway.
        }
      }),
    close: async () => {
      state.closed = true;
      clearInterval(state.timer);
      await queue(async () => {
        state.opened?.drop();
        state.opened = undefined;
      });
    },
  };
  return line;
}

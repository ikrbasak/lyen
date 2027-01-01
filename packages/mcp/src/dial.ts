import { Client } from '@modelcontextprotocol/client';
import type { PriorDiscovery } from '@modelcontextprotocol/client';
import type { ClientOptions } from '#src/options';
import { reach, cfg as wire } from '#src/transport';

export const cfg = {
  timeout: 60_000,
  keep: 60_000,
  idle: 300_000,
  probe: 5000,
  pages: 64,
} as const;

function make({ id, log, keep = cfg.keep, server, timeout = cfg.timeout }: ClientOptions): Client {
  function note(...args: unknown[]): void {
    log.debug({ server: id, note: args.map(String).join(' ') }, 'MCP');
  }
  const local = 'command' in server;
  const client = new Client(
    { name: 'lyen', version: wire.version },
    {
      capabilities: { elicitation: { form: {}, url: {} } },
      versionNegotiation: {
        mode: 'auto',
        // An older program may not answer the question for its version at all.
        ...(local && { probe: { timeoutMs: Math.min(cfg.probe, timeout) } }),
      },
      inputRequired: { autoFulfill: false },
      defaultCacheTtlMs: keep,
      listMaxPages: cfg.pages,
      logger: { debug: note, warn: note },
      // Forgets old lists at once. A remote server would have to keep a stream open for it.
      ...(local && { listChanged: { tools: { autoRefresh: false, onChanged: note } } }),
    },
  );
  // Servers of older versions ask while the call is open, and it cannot wait for days.
  client.setRequestHandler('elicitation/create', async () => ({ action: 'cancel' }));
  return client;
}

// Why this side ended a connection, which the errors of its requests do not say.
const floods = new WeakMap<Client, RangeError>();

/**
 * Finds out why a request of a client failed.
 *
 * @param client - The client.
 * @param error - The error of the request.
 * @returns The real reason.
 */
export function reason(client: Client, error: unknown): unknown {
  return floods.get(client) ?? error;
}

/** Opens connections to one server. */
export type Dial = () => Promise<Client>;

/**
 * Prepares to connect to a server.
 *
 * @param opts - The options of the client.
 * @returns A function that opens a new connection.
 */
export function dialer(opts: ClientOptions): Dial {
  const { id, log, timeout = cfg.timeout, server } = opts;
  const known: { prior?: PriorDiscovery | undefined } = {};
  return async () => {
    const client = make(opts);
    const { prior } = known;
    try {
      const transport = await reach(opts, (error) => {
        floods.set(client, error);
        void client.close();
      });
      await client.connect(transport, { timeout, ...(prior && { prior }) });
    } catch (error) {
      known.prior = undefined;
      await Promise.allSettled([client.close()]);
      throw reason(client, error);
    }
    const discover = client.getDiscoverResult();
    // Asking a program for its version starts it twice, so that is done only once.
    if ('command' in server) {
      known.prior = discover ? { kind: 'modern', discover } : { kind: 'legacy' };
    }
    log.debug({ server: id, protocol: client.getNegotiatedProtocolVersion() }, 'MCP connected');
    return client;
  };
}

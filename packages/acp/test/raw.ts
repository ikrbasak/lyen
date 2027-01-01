import { PassThrough } from 'node:stream';
import { createInterface } from 'node:readline';
import { onTestFinished } from 'vitest';
import { isdata } from '#src/data';
import type { Data } from '#src/data';
import type { Connection } from '#src/index';
import type { Site } from '#test/app';

export function dataof(value: unknown): Data {
  if (!isdata(value)) {
    throw new Error('This is not an object');
  }
  return value;
}

/** An editor that writes lines by hand. */
export type Wire = {
  readonly input: PassThrough;
  readonly output: PassThrough;
  /** Sends a request without waiting. */
  readonly send: (id: unknown, method: string, params?: unknown) => void;
  /** Writes something as it is. */
  readonly write: (text: string) => void;
  /** The next message of the server. */
  readonly hear: () => Promise<Data>;
  /** Sends a request, and skips to its answer. */
  readonly call: (method: string, params?: unknown) => Promise<Data>;
  /** Resolves when the server is done with this editor. */
  readonly served: Promise<void>;
};

export function wire({ server }: Site, more: Partial<Connection> = {}): Wire {
  const [input, output] = [new PassThrough(), new PassThrough()];
  const served = server.serve({ input, output, ...more });
  const lines = createInterface({ input: output })[Symbol.asyncIterator]();
  const now = { count: 0 };
  onTestFinished(async () => {
    input.end();
    await served;
  });
  function write(text: string): void {
    input.write(text);
  }
  function send(id: unknown, method: string, params: unknown = {}): void {
    write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  }
  async function hear(): Promise<Data> {
    const { value } = await lines.next();
    return dataof(JSON.parse(String(value)));
  }
  return {
    input,
    output,
    served,
    send,
    write,
    hear,
    call: async (method, params): Promise<Data> => {
      now.count += 1;
      const id = `call ${now.count}`;
      send(id, method, params);
      for (;;) {
        const message = await hear();
        if (message.id === id) {
          return message;
        }
      }
    },
  };
}

// Opens a session.
export async function open({ call }: Wire, cwd = '/work'): Promise<string> {
  await call('initialize', { protocolVersion: 1 });
  const { result } = await call('session/new', { cwd, mcpServers: [] });
  return String(dataof(result).sessionId);
}

export function say(sessionId: string, text: string): Data {
  return { sessionId, prompt: [{ type: 'text', text }] };
}

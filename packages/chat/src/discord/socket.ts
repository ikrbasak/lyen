import { isdata, parse } from '#src/data';
import type { Data } from '#src/data';

/** A connection that gives what it receives in order. */
export type Socket = {
  readonly frames: AsyncIterable<Data>;
  readonly send: (op: number, data: unknown) => void;
  readonly close: () => void;
  /** The code that the other side closed it with, once it is closed. */
  readonly code: () => number | undefined;
};

// Any code but 1000 and 1001, after which Discord would end the session.
// https://docs.discord.com/developers/events/gateway#initiating-a-disconnect
const cfg = { code: 4000 } as const;

/**
 * Opens a WebSocket.
 *
 * @param url - Where to.
 * @param first - Sees each frame at once, before those that wait. Returns whether it is dealt with.
 * @returns The connection. `frames` ends when it is closed, by whomever.
 */
export function dial(url: string, first: (frame: Data) => boolean): Socket {
  const ws = new WebSocket(url);
  const queue: Data[] = [];
  const now = { over: false, code: undefined as number | undefined };
  let bell = Promise.withResolvers<boolean>();
  function end(code?: number): void {
    now.over = true;
    now.code ??= code;
    bell.resolve(true);
  }
  ws.addEventListener('message', ({ data }) => {
    const frame = typeof data === 'string' ? parse(data) : undefined;
    if (isdata(frame) && !first(frame)) {
      queue.push(frame);
      bell.resolve(true);
    }
  });
  ws.addEventListener('close', ({ code }) => {
    end(code);
  });
  ws.addEventListener('error', () => {
    end();
  });
  async function* frames(): AsyncGenerator<Data> {
    while (!now.over) {
      const next = queue.shift();
      if (next) {
        yield next;
      } else {
        await bell.promise;
        bell = Promise.withResolvers<boolean>();
        if (now.over) {
          bell.resolve(true);
        }
      }
    }
  }
  const res: Socket = {
    frames: frames(),
    send: (op, data) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify(
            Object.fromEntries([
              ['op', op],
              ['d', data],
            ]),
          ),
        );
      }
    },
    close: () => {
      // The other side may be gone, so nobody waits for it.
      end();
      ws.close(cfg.code);
    },
    code: () => now.code,
  };
  return res;
}

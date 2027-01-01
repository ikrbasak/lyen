import { isjson, parse } from '#src/realtime/wire';
import type { Json } from '#src/realtime/wire';

const cfg = { normal: 1000 } as const;

export type Line = { readonly send: (event: Json) => void; readonly close: () => void };

type Ends = {
  readonly on: (event: Json, line: Line) => void;
  /** Called once if the connection is lost, or could not be made. */
  readonly lost: (error: Error) => void;
};

/**
 * Opens a WebSocket that carries JSON.
 *
 * @param url - Its address.
 * @param headers - What to send with the first request, such as a key.
 * @param ends - Who gets what comes in.
 * @returns A way to send. Nothing is sent once it is closed.
 */
export function dial(url: string, headers: Readonly<Record<string, string>>, ends: Ends): Line {
  const socket = new WebSocket(url, { headers });
  const now = { over: false };

  function lose(why: string): void {
    if (!now.over) {
      now.over = true;
      ends.lost(new Error(`The connection to the realtime model is lost: ${why}`));
    }
  }
  const line: Line = {
    send: (event) => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(event));
      }
    },
    close: () => {
      now.over = true;
      socket.close(cfg.normal);
    },
  };
  socket.addEventListener('message', ({ data }) => {
    const event = parse(data);
    if (!now.over && isjson(event)) {
      ends.on(event, line);
    }
  });
  socket.addEventListener('error', () => {
    lose('it failed');
  });
  socket.addEventListener('close', ({ code, reason }) => {
    lose(reason === '' ? `code ${code}` : reason);
  });
  return line;
}

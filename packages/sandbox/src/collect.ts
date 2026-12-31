import { Buffer } from 'node:buffer';
import type { Piece } from '#src/sandbox';

/** Why something was stopped before its end. */
export type Stop = 'time' | 'output' | 'abort' | 'broken';

type Options = {
  readonly max: number;
  readonly output: ((piece: Piece) => void) | undefined;
  readonly stop: (why: Stop) => void;
};

export type Collector = {
  readonly take: (from: Piece['from'], chunk: Buffer) => void;
  readonly all: (from: Piece['from']) => Buffer;
  /** Throws what the user's function has thrown. */
  readonly check: () => void;
};

// Keeps what a program writes, up to a limit, and passes it on.
export function collector({ max, output, stop }: Options): Collector {
  const parts: Record<Piece['from'], Buffer[]> = { out: [], err: [] };
  const text = { out: new TextDecoder(), err: new TextDecoder() };
  const now: { size: number; closed: boolean; error?: { readonly value: unknown } } = {
    size: 0,
    closed: false,
  };
  function end(why: Stop): void {
    now.closed = true;
    stop(why);
  }
  function send(from: Piece['from'], part: Buffer): void {
    try {
      output?.({ from, text: text[from].decode(part, { stream: true }) });
    } catch (error) {
      now.error = { value: error };
      end('broken');
    }
  }
  const res: Collector = {
    take: (from, chunk) => {
      if (now.closed) {
        return;
      }
      const part = chunk.subarray(0, max - now.size);
      now.size += part.length;
      parts[from].push(part);
      send(from, part);
      if (part.length < chunk.length) {
        end('output');
      }
    },
    all: (from) => Buffer.concat(parts[from]),
    check: () => {
      if (now.error) {
        throw now.error.value;
      }
    },
  };
  return res;
}

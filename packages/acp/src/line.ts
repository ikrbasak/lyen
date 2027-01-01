import { once } from 'node:events';
import type { Writable } from 'node:stream';

const newline = '\n';

// Reads until the other side ends or the signal aborts, also if nothing comes any more.
async function* until<TItem>(
  input: AsyncIterable<TItem>,
  signal: AbortSignal,
): AsyncGenerator<TItem, void> {
  const items = input[Symbol.asyncIterator]();
  const gone = Promise.withResolvers<true>();
  function leave(): void {
    gone.resolve(true);
  }
  signal.addEventListener('abort', leave, { once: true });
  try {
    while (!signal.aborted) {
      const next = await Promise.race([items.next(), gone.promise]);
      if (next === true || next.done === true) {
        return;
      }
      yield next.value;
    }
  } finally {
    signal.removeEventListener('abort', leave);
  }
}

// Reads line by line. One that is too long is skipped without being kept, and given as `undefined`.
export async function* lines(
  input: AsyncIterable<Uint8Array | string>,
  max: number,
  signal: AbortSignal,
): AsyncGenerator<string | undefined, void> {
  const decoder = new TextDecoder();
  const now: { parts: string[]; size: number } = { parts: [], size: 0 };
  function add(text: string): void {
    now.size += text.length;
    if (now.size > max) {
      now.parts = [];
    } else {
      now.parts.push(text);
    }
  }
  function take(): string | undefined {
    const line = now.size > max ? undefined : now.parts.join('');
    now.parts = [];
    now.size = 0;
    return line;
  }
  for await (const chunk of until(input, signal)) {
    const text = typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
    const [first = '', ...rest] = text.split(newline);
    add(first);
    for (const part of rest) {
      const line = take();
      if (line !== '') {
        yield line;
      }
      add(part);
    }
  }
}

/** Writes messages one after the other. */
export type Pen = {
  readonly write: (message: unknown) => void;
  /** Resolves when all of them were handed over. */
  readonly flush: () => Promise<void>;
};

// Waits for a slow reader, so that only its own messages are kept in memory.
export function pen(output: Writable, signal: AbortSignal): Pen {
  const now = { tail: Promise.resolve() };
  async function add(before: Promise<void>, text: string): Promise<void> {
    await before;
    if (!signal.aborted && output.writable && !output.write(text)) {
      await Promise.allSettled([once(output, 'drain', { signal })]);
    }
  }
  return {
    write: (message): void => {
      // JSON has no line break of its own.
      now.tail = add(now.tail, `${JSON.stringify(message)}${newline}`);
    },
    flush: async (): Promise<void> => now.tail,
  };
}

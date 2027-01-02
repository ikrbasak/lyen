import { once } from 'node:events';
import path from 'node:path';
import { setInterval as every } from 'node:timers/promises';
import { Worker } from 'node:worker_threads';
import { FileError } from '#src/error';
import type { Found, Kind, Order, Reply } from '#src/reply';

const cfg = { timeout: 60_000, memory: 512, look: 20, mega: 1_000_000 } as const;

/** How to read a file that can be large. */
export type ReadOptions = {
  /** The most milliseconds to work on it. 60,000 by default. */
  readonly timeout?: number;
  /**
   * The most megabytes of memory to use, 512 by default. A small file can unpack to gigabytes. It is
   * looked at every 20 ms, so a bit more can be in use for a moment.
   */
  readonly memory?: number;
  readonly signal?: AbortSignal;
};

const names: Readonly<Record<Kind, string>> = {
  pdf: 'PDF',
  docx: 'Word file',
  pptx: 'PowerPoint file',
  xlsx: 'Excel file',
};

function isreply(value: unknown): value is Reply {
  return typeof value === 'object' && value !== null && ('pages' in value || 'reason' in value);
}

// The file next to this one, both when it is built and in the tests.
function start(memory: number): Worker {
  const file = new URL(`worker${path.extname(import.meta.url)}`, import.meta.url);
  return new Worker(file, {
    env: {},
    execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: memory },
  });
}

// The bytes that a thread has in use. A busy machine takes a while to start one, and until then there
// is nothing to ask.
async function used(worker: Worker): Promise<number> {
  try {
    const { external_memory: buffers, used_heap_size: heap } = await worker.getHeapStatistics();
    return buffers + heap;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ERR_WORKER_NOT_RUNNING') {
      return 0;
    }
    throw error;
  }
}

type Limits = { readonly name: string; readonly memory: number; readonly signal: AbortSignal };

// The limit of a thread does not count buffers, and those are what a file unpacks to.
async function watch(worker: Worker, { name, memory, signal }: Limits): Promise<never> {
  const looks = every(cfg.look, undefined, { signal });
  for (let look = await looks.next(); look.done !== true; look = await looks.next()) {
    const bytes = await used(worker);
    if (bytes > memory * cfg.mega) {
      throw new FileError('limit', `The ${name} took more than ${memory} MB of memory`);
    }
  }
  throw new Error('Nobody waits any more');
}

async function ask(order: Order, limits: Limits): Promise<unknown> {
  const worker = start(limits.memory);
  const over = new AbortController();
  const signal = AbortSignal.any([limits.signal, over.signal]);
  try {
    worker.postMessage(order, []);
    const replies: readonly unknown[] = await Promise.race([
      once(worker, 'message', { signal }),
      watch(worker, { ...limits, signal }),
    ]);
    return replies[0];
  } finally {
    over.abort();
    await worker.terminate();
  }
}

function check(reply: unknown, name: string): Found {
  if (!isreply(reply)) {
    throw new FileError('damaged', `The ${name} cannot be read`);
  }
  if ('reason' in reply) {
    throw new FileError(reply.reason, `The ${name} ${reply.message}`);
  }
  if (reply.pages.every(({ text }) => text === '')) {
    const hint = name === names.pdf ? '. It may be a scan, or need `pdfjs-dist`' : '';
    throw new FileError('empty', `The ${name} has no text${hint}`);
  }
  return reply;
}

/** What to read, and how. */
export type Source = ReadOptions & {
  readonly kind: Kind;
  readonly data: Uint8Array;
  readonly password?: string | undefined;
};

// Reads a file in a thread of its own, which is ended when it takes too much.
export async function read(source: Source): Promise<Found> {
  const { kind, data, password, timeout = cfg.timeout, memory = cfg.memory, signal } = source;
  signal?.throwIfAborted();
  const name = names[kind];
  const late = AbortSignal.timeout(timeout);
  try {
    // A plain copy, because a thread cannot get a `Buffer`.
    const order: Order = { kind, data: new Uint8Array(data), password };
    const both = signal ? AbortSignal.any([signal, late]) : late;
    return check(await ask(order, { name, memory, signal: both }), name);
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof FileError) {
      throw error;
    }
    if (error instanceof Error && 'code' in error && error.code === 'ERR_WORKER_OUT_OF_MEMORY') {
      throw new FileError('limit', `The ${name} took more than ${memory} MB of memory`, {
        cause: error,
      });
    }
    throw late.aborted
      ? new FileError('limit', `The ${name} took more than ${timeout} ms`, { cause: error })
      : new FileError('damaged', `The ${name} cannot be read`, { cause: error });
  }
}

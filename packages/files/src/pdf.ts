import { once } from 'node:events';
import path from 'node:path';
import { setInterval as every } from 'node:timers/promises';
import { Worker } from 'node:worker_threads';
import { FileError } from '#src/error';
import type { Order, Pdf, Reply } from '#src/reply';

const cfg = { timeout: 60_000, memory: 512, look: 20, mega: 1_000_000 } as const;

/** How to read a {@link pdf}. */
export type PdfOptions = {
  /** Opens a file that is locked. */
  readonly password?: string;
  /** The most milliseconds to work on it. 60,000 by default. */
  readonly timeout?: number;
  /**
   * The most megabytes of memory to use, 512 by default. A small file can unpack to gigabytes. It is
   * looked at every 20 ms, so a bit more can be in use for a moment.
   */
  readonly memory?: number;
  readonly signal?: AbortSignal;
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

// The limit of a thread does not count buffers, and those are what a file unpacks to.
async function watch(worker: Worker, memory: number, signal: AbortSignal): Promise<never> {
  const looks = every(cfg.look, undefined, { signal });
  for (let look = await looks.next(); look.done !== true; look = await looks.next()) {
    const bytes = await used(worker);
    if (bytes > memory * cfg.mega) {
      throw new FileError('limit', `The PDF took more than ${memory} MB of memory`);
    }
  }
  throw new Error('Nobody waits any more');
}

type Limits = { readonly memory: number; readonly signal: AbortSignal };

async function ask(order: Order, { memory, signal }: Limits): Promise<unknown> {
  const worker = start(memory);
  const over = new AbortController();
  const both = AbortSignal.any([signal, over.signal]);
  try {
    worker.postMessage(order, []);
    const replies: readonly unknown[] = await Promise.race([
      once(worker, 'message', { signal: both }),
      watch(worker, memory, both),
    ]);
    return replies[0];
  } finally {
    over.abort();
    await worker.terminate();
  }
}

/**
 * Reads the text of a PDF, page by page, so that a hit of `createSearch` can
 * name its page. It works in a thread of its own, which is ended when it takes
 * too long or too much memory, or `signal` aborts. It never runs or fetches
 * anything. Text comes in the order of the file, except that columns which are
 * drawn line by line are put one after the other. The cells of a table have a
 * tab between them. Rejects with a {@link FileError} if the file is damaged or
 * locked, takes too much, or has no text on any page, as a scan.
 *
 * @param data - The bytes of the file. They are copied.
 * @param opts - A password, and when to give up.
 * @returns The title and the pages. A page that is only a picture has an empty text.
 *
 * @example
 * ```ts
 * const { title, pages } = await pdf(await readFile("report.pdf"));
 * await docs.add([{ id: "report", pages, data: { title } }]);
 * ```
 */
export async function pdf(data: Uint8Array, opts: PdfOptions = {}): Promise<Pdf> {
  const { password, timeout = cfg.timeout, memory = cfg.memory, signal } = opts;
  signal?.throwIfAborted();
  const late = AbortSignal.timeout(timeout);
  try {
    // A plain copy, because a thread cannot get a `Buffer`.
    const order: Order = { data: new Uint8Array(data), password };
    const reply = await ask(order, {
      memory,
      signal: signal ? AbortSignal.any([signal, late]) : late,
    });
    if (!isreply(reply)) {
      throw new FileError('damaged', 'The PDF cannot be read');
    }
    if ('reason' in reply) {
      throw new FileError(reply.reason, reply.message);
    }
    if (reply.pages.every(({ text }) => text === '')) {
      throw new FileError('empty', 'The PDF has no text. It may be a scan, or need `pdfjs-dist`');
    }
    return reply;
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof FileError) {
      throw error;
    }
    if (error instanceof Error && 'code' in error && error.code === 'ERR_WORKER_OUT_OF_MEMORY') {
      throw new FileError('limit', `The PDF took more than ${memory} MB of memory`, {
        cause: error,
      });
    }
    throw late.aborted
      ? new FileError('limit', `The PDF took more than ${timeout} ms`, { cause: error })
      : new FileError('damaged', 'The PDF cannot be read', { cause: error });
  }
}

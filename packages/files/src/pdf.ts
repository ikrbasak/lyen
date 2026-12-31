import { once } from 'node:events';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { FileError } from '#src/error';
import type { Order, Pdf, Reply } from '#src/reply';

const cfg = { timeout: 60_000, memory: 1024 } as const;

/** How to read a {@link pdf}. */
export type PdfOptions = {
  /** Opens a file that is locked. */
  readonly password?: string;
  /** The most milliseconds to work on it. 60,000 by default. */
  readonly timeout?: number;
  readonly signal?: AbortSignal;
};

function isreply(value: unknown): value is Reply {
  return typeof value === 'object' && value !== null && ('pages' in value || 'reason' in value);
}

// The file next to this one, both when it is built and in the tests.
function start(): Worker {
  const file = new URL(`worker${path.extname(import.meta.url)}`, import.meta.url);
  return new Worker(file, {
    env: {},
    execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: cfg.memory },
  });
}

async function ask(order: Order, signal: AbortSignal): Promise<unknown> {
  const worker = start();
  try {
    worker.postMessage(order, []);
    const replies: readonly unknown[] = await once(worker, 'message', { signal });
    return replies[0];
  } finally {
    await worker.terminate();
  }
}

/**
 * Reads the text of a PDF, page by page, so that a hit of `createSearch` can
 * name its page. It works in a thread of its own, which is ended when it takes
 * too long or `signal` aborts. It never runs or fetches anything. Text comes in
 * the order of the file, so columns and tables can be mixed up. Rejects with a
 * {@link FileError} if the file is damaged or locked, takes too long, or has no
 * text on any page, as a scan.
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
  const { password, timeout = cfg.timeout, signal } = opts;
  signal?.throwIfAborted();
  const late = AbortSignal.timeout(timeout);
  try {
    // A plain copy, because a thread cannot get a `Buffer`.
    const order: Order = { data: new Uint8Array(data), password };
    const reply = await ask(order, signal ? AbortSignal.any([signal, late]) : late);
    if (!isreply(reply)) {
      throw new FileError('damaged', 'The PDF cannot be read');
    }
    if ('reason' in reply) {
      throw new FileError(reply.reason, reply.message);
    }
    if (reply.pages.every(({ text }) => text === '')) {
      throw new FileError('empty', 'The PDF has no text. It may be a scan');
    }
    return reply;
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof FileError) {
      throw error;
    }
    throw late.aborted
      ? new FileError('limit', `The PDF took more than ${timeout} ms`, { cause: error })
      : new FileError('damaged', 'The PDF cannot be read', { cause: error });
  }
}

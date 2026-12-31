import { PageError } from '#src/error';
import type { Live } from '#src/desk';
import type { Term } from '#src/look';

/** Said to a model when nothing is left of a page. */
export const gone =
  'This page is not open. If it was, it has been closed, because nobody used it for a while, the browser ended or the program restarted. Its logins and all that was typed are gone. Whether the last action was carried out is not known. Open the address again';

type Work<TData> = (live: Live, term: Term) => Promise<TData>;

type Now = {
  live?: Promise<Live> | undefined;
  /** The end of the last action. */
  last: Promise<unknown>;
  timer?: NodeJS.Timeout | undefined;
  over: boolean;
};

// Errors of Playwright hold a log with parts of the page and what was typed.
function translate(error: unknown, live: Live | undefined, risky: boolean): unknown {
  if (error instanceof PageError) {
    return error;
  }
  const text = error instanceof Error ? error.message : String(error);
  const [first = ''] = text.split('\n');
  const why = live?.mask.hide(first) ?? first;
  return risky
    ? new PageError(
        'unsure',
        `This may have been carried out or not: ${why}. Read the page before you try again`,
      )
    : new PageError('failed', why);
}

async function within<TData>(work: Promise<TData>, signal: AbortSignal): Promise<TData> {
  const { promise, reject } = Promise.withResolvers<never>();
  function stop(): void {
    reject(signal.reason);
  }
  signal.addEventListener('abort', stop, { once: true });
  try {
    signal.throwIfAborted();
    return await Promise.race([work, promise]);
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

/** Something to do with the pages. `risky` if it changes something outside. */
type Task = { readonly signal?: AbortSignal | undefined; readonly risky?: boolean };

/** The pages of one key, and what is done with them, one after the other. */
export type Line = {
  readonly use: <TData>(work: Work<TData>, task?: Task) => Promise<TData>;
  readonly end: () => Promise<void>;
};

/** What a line needs. */
export type LineOptions = {
  readonly time: number;
  readonly idle: number;
  readonly create: () => Promise<Live>;
  /** Hears that the pages are closed. */
  readonly leave: () => void;
};

/**
 * Begins to use pages. They are opened with the first use, and closed when
 * nobody has used them for a while.
 *
 * @param opts - How to open them, and for how long.
 * @returns The line.
 */
export function line(opts: LineOptions): Line {
  const { time, idle, create, leave } = opts;
  const now: Now = { last: Promise.resolve(), over: false };
  async function end(): Promise<void> {
    clearTimeout(now.timer);
    if (now.over) {
      return;
    }
    now.over = true;
    leave();
    const [res] = await Promise.allSettled([now.live]);
    await (res.status === 'fulfilled' ? res.value?.close() : undefined);
  }
  async function start(): Promise<Live> {
    const live = await create();
    live.context.on('close', () => {
      // The browser can end by itself.
      void end();
    });
    return live;
  }
  async function find(): Promise<Live> {
    if (now.over) {
      throw new PageError('gone', gone);
    }
    now.live ??= start();
    try {
      return await now.live;
    } catch (error) {
      await end();
      throw error;
    }
  }
  async function run<TData>(
    work: Work<TData>,
    { signal: own, risky = false }: Task,
  ): Promise<TData> {
    clearTimeout(now.timer);
    const seen: { live?: Live } = {};
    const limit = AbortSignal.timeout(time);
    const signal = own ? AbortSignal.any([own, limit]) : limit;
    try {
      seen.live = await within(find(), signal);
      return await within(work(seen.live, { timeout: time, signal }), signal);
    } catch (error) {
      own?.throwIfAborted();
      throw translate(error, seen.live, risky);
    } finally {
      if (!now.over) {
        now.timer = setTimeout(() => {
          void end();
        }, idle).unref();
      }
    }
  }
  const res: Line = {
    end,
    use: async (work, task = {}) => {
      const before = now.last;
      const mine = Promise.withResolvers<boolean>();
      // One that gives up must not let the next one pass the others.
      now.last = Promise.all([before, mine.promise]);
      try {
        await (task.signal ? within(before, task.signal) : before);
        return await run(work, task);
      } finally {
        mine.resolve(true);
      }
    },
  };
  return res;
}

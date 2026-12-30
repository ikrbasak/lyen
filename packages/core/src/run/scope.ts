import type { Message } from '#src/agent/message';
import { SuspendedError } from '#src/run/error';
import { silent } from '#src/service/log';
import type { Logger } from '#src/service/log';
import { parse } from '#src/tool/schema';
import type { Out, Schema } from '#src/tool/schema';
import type { Cache } from '#src/service/cache';
import type { Store } from '#src/service/store';
import type { Span, Tracer } from '#src/service/trace';

/** What happened in a run. */
export type Happening =
  | { readonly type: 'start'; readonly input: unknown }
  | { readonly type: 'end'; readonly data: unknown }
  | { readonly type: 'data'; readonly data: unknown }
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'reasoning'; readonly text: string };

/**
 * One event of a stream. `path` holds the keys from the tool that was run down
 * to the tool the event is from, so events of nested tools can be told apart.
 *
 * @example
 * ```ts
 * for await (const event of app.stream("chat", "Hi")) {
 *   if (event.type === "text") process.stdout.write(event.text);
 * }
 * ```
 */
export type Event = Happening & { readonly path: readonly string[] };

/**
 * What a run shares with everything it calls. Apps create it; pass it on when a
 * tool calls another tool's `run` directly.
 *
 * @example
 * ```ts
 * run: async ({ input, deps, scope }) => user.run({ input, deps, scope }),
 * ```
 */
export type Scope = {
  readonly id: string;
  readonly path: readonly string[];
  readonly signal: AbortSignal;
  readonly log: Logger;
  readonly store: Store | undefined;
  readonly cache: Cache | undefined;
  readonly trace: Tracer | undefined;
  readonly span: Span | undefined;
  readonly emit: ((event: Event) => void) | undefined;
  /** Progress saved when the run paused. */
  readonly state: unknown;
  /** Saves progress, so a run that is cut off can continue from it. */
  readonly save: ((state: unknown) => Promise<void>) | undefined;
  /** Whether a worker runs this, which frees the process while the run sleeps. */
  readonly durable: boolean;
  /** The answer a paused run continues with. */
  readonly answer: { readonly value: unknown } | undefined;
  /** Takes the messages sent with `app.nudge` since the last call. Only the outermost agent reads them. */
  readonly inbox: (() => readonly Message[]) | undefined;
};

/** Which run a function is called in. */
export type Run = {
  /** Stays the same when a paused run continues. */
  readonly id: string;
  /** The keys from the tool that was run down to this one. */
  readonly path: readonly string[];
};

/** What a tool's `run` gets besides `input` and `deps`. */
export type Context = {
  readonly run: Run;
  /** Aborts when the run is cancelled or the tool times out. */
  readonly signal: AbortSignal;
  /** The app's logger, which adds this tool and run to each line. */
  readonly log: Logger;
  readonly scope: Scope;
  /** Sends progress to whoever streams the run. */
  readonly emit: (data: unknown) => void;
  /**
   * Pauses the run until someone answers, then returns the validated answer.
   * The tool runs again from its start when the run continues, so put work that
   * must not repeat in a `step`.
   *
   * @example
   * ```ts
   * const sure = await ask({ text: "Refund $20?" }, z.boolean());
   * ```
   */
  readonly ask: <TSchema extends Schema>(
    question: unknown,
    schema: TSchema,
  ) => Promise<Out<TSchema>>;
  /**
   * Does some work once. If the tool runs again, because the run was paused or
   * cut off, `step` returns the saved result instead. The result must be plain
   * data, and the steps must come in the same order each time.
   *
   * @example
   * ```ts
   * const order = await step(() => deps.shop.order(input.id));
   * ```
   */
  readonly step: <TData>(work: () => Promise<TData>) => Promise<TData>;
  /**
   * Waits for some milliseconds. In a worker the wait survives a restart and
   * holds no process.
   *
   * @example
   * ```ts
   * await sleep(60_000);
   * ```
   */
  readonly sleep: (delay: number) => Promise<void>;
};

export function root(opts: Partial<Scope> = {}): Scope {
  return {
    id: crypto.randomUUID(),
    path: [],
    signal: new AbortController().signal,
    log: silent,
    store: undefined,
    cache: undefined,
    trace: undefined,
    span: undefined,
    emit: undefined,
    state: undefined,
    save: undefined,
    durable: false,
    answer: undefined,
    inbox: undefined,
    ...opts,
  };
}

export function details({ id, path }: Scope): Run {
  return { id, path };
}

// The longest that a timer can take. A longer one would end at once.
const longest = 2_147_483_647;

// Rejects when the signal aborts before the time is over.
export async function wait(delay: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  if (delay > longest) {
    await wait(longest, signal);
    await wait(delay - longest, signal);
    return;
  }
  const { promise, resolve, reject } = Promise.withResolvers<boolean>();
  function stop(): void {
    reject(signal.reason);
  }
  const timer = setTimeout(resolve, delay, true);
  signal.addEventListener('abort', stop, { once: true });
  try {
    await promise;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}

// Each `ask`, `step` and `sleep` leaves one entry, in the order they were called.
type Done<TData> = {
  readonly value: TData;
};

// Does not look for `value`, because JSON drops it when it is `undefined`.

function isdone<TData>(item: unknown): item is Done<TData> {
  return typeof item === 'object' && item !== null;
}

// A sleep keeps when it ends, so a run that is cut off waits only for what is left.
function isnap(item: unknown): item is { readonly until: number } {
  return typeof item === 'object' && item !== null && 'until' in item;
}

function saved({ state, answer }: Scope): unknown[] {
  const old: readonly unknown[] = Array.isArray(state) ? state : [];
  return answer ? [...old, answer] : [...old];
}

export function context(tool: string, scope: Scope): Context {
  const done = saved(scope);
  let next = 0;
  function take(): unknown {
    next += 1;
    return done[next - 1];
  }
  async function add(item: unknown): Promise<void> {
    done.push(item);
    await scope.save?.(done);
  }
  const ctx: Context = {
    scope,
    run: details(scope),
    signal: scope.signal,
    log: scope.log.child({ tool, run: scope.id }),
    emit: (data) => {
      scope.emit?.({ type: 'data', data, path: scope.path });
    },
    ask: async (question, schema) => {
      const old = take();
      if (!isdone(old)) {
        throw new SuspendedError({ id: scope.id, question, state: done });
      }
      return parse(schema, old.value, tool);
    },
    step: async <TData>(work: () => Promise<TData>): Promise<TData> => {
      const old = take();
      if (isdone<TData>(old)) {
        return old.value;
      }
      const value = await work();
      await add({ value });
      return value;
    },
    sleep: async (delay) => {
      const old = take();
      const until = isnap(old) ? old.until : Date.now() + delay;
      if (!isnap(old)) {
        await add({ until });
      }
      if (scope.durable && until > Date.now()) {
        throw new SuspendedError({ id: scope.id, question: { type: 'sleep' }, state: done, until });
      }
      await wait(until - Date.now(), scope.signal);
    },
  };
  return ctx;
}

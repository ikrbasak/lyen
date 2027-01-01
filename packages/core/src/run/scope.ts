import { newid } from '#src/run/id';
import type { FileBlock, Message, SourceBlock } from '#src/agent/message';
import { silent } from '#src/service/log';
import type { Logger } from '#src/service/log';
import type { Out, Schema } from '#src/tool/schema';
import type { Cache } from '#src/service/cache';
import type { Topic, WaitOptions } from '#src/run/topic';
import type { Store } from '#src/service/store';
import type { Span, Tags, Tracer } from '#src/service/trace';
import type { Mail } from '#src/talk/mail';

/**
 * What happened in a run. `call` tells apart the calls of one tool, and is the
 * id that the model gave, if a model called it. A tool that pauses neither ends
 * nor fails, and starts again when the run goes on. `by` is the provider of the
 * model, if that runs the tool. `message` is one that a person sent while the
 * agent worked, once the agent has read it.
 */
export type Happening =
  | { readonly type: 'start'; readonly input: unknown; readonly call: string; readonly by?: string }
  | { readonly type: 'end'; readonly data: unknown; readonly call: string; readonly by?: string }
  | { readonly type: 'fail'; readonly error: string; readonly call: string; readonly by?: string }
  | { readonly type: 'data'; readonly data: unknown }
  | { readonly type: 'message'; readonly message: Message }
  | { readonly type: 'source'; readonly source: SourceBlock; readonly message: string }
  | { readonly type: 'file'; readonly file: FileBlock; readonly message: string }
  | {
      readonly type: 'text' | 'reasoning';
      readonly text: string;
      /** The message it is a piece of. An agent can write several in one run. */
      readonly message: string;
    };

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
  /** Labels for traces. */
  readonly tags: Tags | undefined;
  readonly span: Span | undefined;
  readonly emit: ((event: Event) => void) | undefined;
  /** The id that a model gave to the call of the next tool. */
  readonly call: string | undefined;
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
  /** What people say in the conversation of this run. Only the outermost agent reads it. */
  readonly mail: Mail | undefined;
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
  /**
   * Waits for an event that is sent from now on, and returns its data, or
   * `undefined` when the time is over. Needs a worker in some process. A run
   * that was queued holds no process while it waits.
   *
   * @example
   * ```ts
   * const order = await wait(paid, { match: { order: input.id }, timeout: 86_400_000 });
   * ```
   */
  readonly wait: <TSchema extends Schema>(
    topic: Topic<TSchema>,
    opts?: WaitOptions<TSchema>,
  ) => Promise<Out<TSchema> | undefined>;
};

export function root(opts: Partial<Scope> = {}): Scope {
  return {
    id: newid(),
    path: [],
    signal: new AbortController().signal,
    log: silent,
    store: undefined,
    cache: undefined,
    trace: undefined,
    tags: undefined,
    span: undefined,
    emit: undefined,
    call: undefined,
    state: undefined,
    save: undefined,
    durable: false,
    answer: undefined,
    inbox: undefined,
    mail: undefined,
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

import type { App, Event, Logger, QueueOptions, Store, Tools } from '@lyen/core';
import type { Data } from '#src/data';

/** Something that an agent is good at, for people and agents that look for one. */
export type Ability = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly tags: readonly string[];
  /** Requests that it can handle. */
  readonly examples?: readonly string[];
};

/** Lets callers be told at an address of theirs when a task changes. */
export type PushOptions = {
  /**
   * The hosts that may be told, such as `partner.example` or `*.partner.example`, or `*` for every
   * public one. The address is the caller's choice, and your server sends a request to it.
   */
  readonly hosts: readonly string[];
  /** Hosts that may be in your own network, and need no HTTPS. None by default. */
  readonly internal?: readonly string[];
};

/** What every server needs to know, whatever its agent needs. */
export type Settings = {
  /** Names the server in the store. Must stay the same. */
  readonly id: string;
  /** What others see of the agent, with the description. */
  readonly name: string;
  /** Tells other agents what it does and when to use it. Leave out what only you should know. */
  readonly description: string;
  /** The version of the agent. `1.0.0` by default. */
  readonly version?: string;
  /** The public address at which your own web server hands requests to `fetch`. */
  readonly url: string;
  /** What the agent is good at. By default one skill with its name and description. */
  readonly skills?: readonly Ability[];
  /** The store of the app, which keeps the tasks. */
  readonly store: Store;
  /** Your Pino logger. Texts of callers are never logged. */
  readonly log: Logger;
  /**
   * Lets the caller answer questions and approve tools. Without it, a task that asks waits for
   * `app.answer`, and the caller only learns that. With `true`, the caller sees each question with
   * the input of the tool. A function says what the caller reads, or nothing if someone else must
   * answer.
   */
  readonly ask?: boolean | ((question: unknown) => string | undefined);
  /** Tells the caller why a task failed. Without a text, it only learns that it did. */
  readonly explain?: (error: string) => string | undefined;
  /** Says what the caller reads about an event while the agent works. Nothing by default. */
  readonly progress?: (event: Event) => string | undefined;
  /** The media types of files that the agent takes. Pictures and PDF by default, and `[]` for none. */
  readonly files?: readonly string[];
  /** The most bytes of one request. 4 MB by default. */
  readonly max?: number;
  /** Milliseconds for which the result of a task can be read. 7 days by default. */
  readonly keep?: number;
  /** How often a task that failed starts again. As in `app.queue` by default. */
  readonly retry?: NonNullable<QueueOptions['retry']>;
  /** Without it, callers cannot ask to be told. */
  readonly push?: PushOptions;
  /** Who offers the agent. */
  readonly provider?: { readonly organization: string; readonly url: string };
  /**
   * How callers must sign in, in the words of the protocol. It only tells them: checking it is up
   * to you.
   */
  readonly security?: {
    readonly schemes: Readonly<Record<string, Data>>;
    readonly requirements: readonly Data[];
  };
};

/** The part of the context that one agent needs. */
export type Own<TContext, TTool extends Tools<never>[string]> = Pick<
  TContext,
  keyof TContext & TTool['needs'][number]
>;

/** For whom a request is answered. `context` is only asked for if the agent needs one. */
export type Visit<TContext> = {
  /**
   * Who sends the request, as your own sign-in found out. A caller only ever reaches its own tasks
   * and conversations, so two that share this value share everything.
   */
  readonly caller: string;
} & ([keyof TContext] extends [never]
  ? { readonly context?: never }
  : {
      /** What the agent needs for this caller. It is saved with the task, so keep secrets out of it. */
      readonly context: TContext;
    });

/** Settings for `server.work`. */
export type Working = {
  /** Milliseconds between two looks for tasks that changed. One second by default. */
  readonly poll?: number;
};

/** An agent of an app that other agents can use. */
export type Server<TContext = Record<never, never>> = {
  /**
   * The public description of the agent, as the protocol wants it. Serve it at
   * `/.well-known/agent-card.json` of your host, without a sign-in.
   *
   * @example
   * ```ts
   * hono.get('/.well-known/agent-card.json', (c) => server.describe(c.req.raw));
   * ```
   */
  readonly describe: (request?: Request) => Response;
  /** The same as plain data. */
  readonly card: Data;
  /**
   * Answers one request of another agent. It does not check who sends it: do that first, and say
   * who it is in `caller`. Only rejects if `caller` is missing.
   *
   * @example
   * ```ts
   * const user = await signin(request);
   * return user
   *   ? server.fetch(request, { caller: user.id })
   *   : new Response('Sign in first', { status: 401 });
   * ```
   */
  readonly fetch: (request: Request, visit: Visit<TContext>) => Promise<Response>;
  /**
   * Tells callers at their own addresses when their tasks change. Needed only with `push`, in at
   * least one process.
   *
   * @example
   * ```ts
   * const worker = server.work();
   * process.once('SIGTERM', async () => worker.stop());
   * ```
   */
  readonly work: (opts?: Working) => { readonly stop: () => Promise<void> };
  /**
   * Forgets tasks that ended, or were lost, and began more than `age` milliseconds ago. Those that
   * still work or wait stay. A message that comes again after that begins a new task.
   *
   * @example
   * ```ts
   * await server.prune({ age: 30 * 86_400_000 });
   * ```
   */
  readonly prune: (opts: { readonly age: number }) => Promise<number>;
};

type Bag = Readonly<Record<string, unknown>>;
type Loose = App<Tools<never>, Bag>;

/** What a server calls of an app, once its types no longer matter. */
export type Runner = {
  // Methods, because `createServer` has checked the name and the context.
  queue(
    name: string,
    input: unknown,
    opts: QueueOptions & { readonly context?: Bag },
  ): Promise<string>;
  readonly peek: Loose['peek'];
  readonly follow: Loose['follow'];
  readonly result: Loose['result'];
} & Pick<Loose, 'answer' | 'stop'>;

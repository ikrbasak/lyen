import type {
  AnswerOptions,
  Heard,
  Line,
  ListenOptions,
  Logger,
  Said,
  SayOptions,
  Store,
  Talking,
} from '@lyen/core';
import type { Incoming, Person, Platform } from '#src/platform';

/** One of the answers that a question offers as a button. */
export type Choice = {
  readonly label: string;
  /** What `app.answer` gets. It is saved, so it must be plain data. */
  readonly value: unknown;
  readonly style?: 'good' | 'bad';
};

/** How a question looks in a chat. */
export type View = {
  /** In Markdown. */
  readonly text: string;
  /** The buttons. Without them, the next message of someone who is allowed to is the answer. */
  readonly choices?: readonly Choice[];
};

/** Who wants to answer what. */
export type Asked = {
  /** Decide by the `id`. Anyone can choose any name. */
  readonly author: Person;
  /** What the run asks. For an approval, it has the `type`, `tool` and `input`. */
  readonly question: unknown;
  readonly run: string;
  /** Whether this person wrote one of the messages that the run works on. */
  readonly own: boolean;
};

/** The words that people see, besides those of the agent. */
export type Words = {
  readonly yes: string;
  readonly no: string;
  /** Under an approval: what it is about. */
  readonly approve: string;
  /** Under a question without buttons. */
  readonly reply: string;
  /** Under a question that nobody can answer any more. */
  readonly closed: string;
  /** Instead of an answer, when a run has failed. The error is only in the log. */
  readonly failed: string;
};

/** Which files reach the model. The model is told of those that do not. */
export type FileLimits = {
  /** The most bytes of one file. 5 MB by default. */
  readonly max?: number;
  /** The most files of one message. 5 by default. */
  readonly count?: number;
  /** The media types. PNG, JPEG, GIF, WebP and PDF by default. */
  readonly types?: readonly string[];
};

/** What every chat needs to know, whatever its agent needs. */
export type Settings = {
  /** Names the chat in the store and in conversations. Must stay the same. */
  readonly id: string;
  /** What people see in logs. */
  readonly name: string;
  readonly description: string;
  readonly platform: Platform;
  /** The store of the app, so that messages survive a crash. */
  readonly store: Store;
  /** The agent's lines and yours can go to the same logger. Texts of people are never logged. */
  readonly log: Logger;
  /**
   * Whether a person may answer a question or approve something. Asked for each click and each
   * reply. Everyone in a channel sees the buttons, so this is the only thing that protects them.
   */
  readonly allow: (asked: Asked) => boolean | Promise<boolean>;
  /**
   * Which messages are for the agent. By default direct ones and those that name it, but none of
   * other bots, because two bots could go on answering each other forever.
   */
  readonly when?: (message: Incoming) => boolean;
  /**
   * What is one conversation outside of direct chats: `thread`, the default, answers each message
   * of a channel in a thread of its own, and `channel` lets a channel share one conversation.
   * Messages in a thread always belong to that thread.
   */
  readonly per?: 'thread' | 'channel';
  /**
   * Whose memory a conversation uses, as the `user` of `app.say`. It must be the same for all
   * messages of a conversation. By default the person in a direct chat, and the channel in others.
   */
  readonly user?: (message: Incoming) => string;
  /** What a message does while the agent works, as in `app.say`. `join` by default. */
  readonly busy?: NonNullable<SayOptions['busy']>;
  readonly files?: FileLimits;
  /** How a question looks. Return nothing for the usual look. */
  readonly ask?: (question: unknown) => View | undefined;
  readonly words?: Partial<Words>;
};

/** What `createChat` takes. `context` is only asked for if the agent needs one. */
export type ChatOptions<TContext> = Settings &
  ([keyof TContext] extends [never]
    ? { readonly context?: never }
    : {
        /**
         * What the agent needs for one person, such as the customer. It is kept with the run, so
         * keep credentials out of it. All messages that one run may read need the same.
         */
        readonly context: (message: Incoming) => TContext;
      });

/** Settings for `chat.work`. */
export type ChatWork = {
  /** How many conversations this process looks after at once. 50 by default. */
  readonly limit?: number;
  /** Milliseconds between two looks for messages that other processes received. 1000 by default. */
  readonly poll?: number;
  /** Milliseconds after which another process takes over from one that is gone. 30,000 by default. */
  readonly lease?: number;
};

/** Looks after conversations until it is stopped. */
export type ChatWorker = {
  /** Lets others go on. Resolves once this process has let go of everything. */
  readonly stop: () => Promise<void>;
};

/** An agent on a chat platform. */
export type Chat = {
  /**
   * Answers a request of the platform. It is checked and saved first, and the agent works after
   * that, so call it from your own server with the raw request. Never rejects.
   *
   * @example
   * ```ts
   * server.post('/slack', async (ctx) => chat.respond(ctx.req.raw));
   * ```
   */
  readonly respond: (request: Request) => Promise<Response>;
  /**
   * Hands messages to the agent and writes its answers. Must run in at least one process, next to
   * a worker of `app.work`. With several, each conversation is looked after by one at a time.
   *
   * @example
   * ```ts
   * const worker = chat.work();
   * process.once('SIGTERM', async () => worker.stop());
   * ```
   */
  readonly work: (opts?: ChatWork) => ChatWorker;
  /**
   * Forgets which messages were answered, if that is more than `age` milliseconds ago. If the
   * platform then sends one again, it is answered again, so keep at least two days.
   *
   * @example
   * ```ts
   * await chat.prune({ age: 7 * 86_400_000 });
   * ```
   */
  readonly prune: (opts: { readonly age: number }) => Promise<number>;
};

/** What a chat calls of an app, once its types no longer matter. */
export type Speaker = {
  // A method, because `createChat` has checked what each agent needs.
  say(
    name: string,
    line: Line,
    opts: SayOptions & { readonly context?: Readonly<Record<string, unknown>> },
  ): Promise<Said>;
  readonly listen: (name: string, talking: Talking, opts: ListenOptions) => AsyncIterable<Heard>;
  readonly answer: (id: string, value: unknown, opts: AnswerOptions) => Promise<void>;
};

import type { Approve, Logger, Schema, Tool } from '@lyen/core';
import type { Ability } from '#src/serve/options';
import type { Result } from '#src/client/result';
import type { State } from '#src/wire';

/** What {@link createClient} takes. */
export type ClientOptions = {
  /** Names the agent in tools, logs and errors. Letters, digits, `-` and `_`. */
  readonly id: string;
  /** What people see. */
  readonly name: string;
  /**
   * Tells your models what the agent does and when to use it. It is your text, because what the
   * agent says about itself is from a stranger.
   */
  readonly description: string;
  /** The address of the agent's card, or only its host if the card is at the usual place. */
  readonly url: string;
  /**
   * Sent with each request, such as a token. Pass a function if they change. They only go to the
   * host of `url`, and to `hosts`.
   */
  readonly headers?:
    | Readonly<Record<string, string>>
    | (() => Readonly<Record<string, string>> | Promise<Readonly<Record<string, string>>>);
  /**
   * Other hosts that the card may send you to, such as `api.partner.example` or
   * `*.partner.example`. They get your `headers` too. None by default.
   */
  readonly hosts?: readonly string[];
  /** Used for all requests, for example for a proxy. It must not follow redirects. */
  readonly fetch?: (url: string, init: RequestInit) => Promise<Response>;
  /** Your Pino logger. */
  readonly log: Logger;
  /** Milliseconds for one request, and for a stream without a sign of life. One minute by default. */
  readonly timeout?: number;
  /** The most bytes of one answer, or of one stream. 10 MB by default. */
  readonly max?: number;
  /** Milliseconds between two looks at a task that cannot be followed. Two seconds by default. */
  readonly poll?: number;
};

/** What an agent says about itself. These are claims of a stranger, for people to read. */
export type AgentCard = {
  readonly name: string;
  readonly description: string;
  readonly version: string;
  readonly skills: readonly Ability[];
};

/** What an agent wants to know. The run pauses with it. Show who asks: the text is not yours. */
export type Question = {
  readonly type: 'a2a';
  /** The id of the client. */
  readonly agent: string;
  /** The id of the task at the agent. */
  readonly task: string;
  /**
   * - `input`: the agent waits for an answer.
   * - `auth`: someone must first sign in or approve something outside, as the text may say.
   */
  readonly state: 'input' | 'auth';
  readonly text: string;
  /** Data that came with it, not checked. */
  readonly data?: unknown;
  /** Why the last answer was not taken. */
  readonly problem?: string;
};

/**
 * The answer to a {@link Question}, for `app.resume` or `app.answer`. `true` and `false` are sent
 * as "yes" and "no". For `auth`, `true` says that it is done, and `false` cancels the task.
 */
export type Answer = string | boolean | { readonly text?: string; readonly data?: unknown };

/** What the events of a run say about the agent, in `data`. */
export type Update = {
  readonly type: 'a2a';
  /** The id of the client. */
  readonly agent: string;
  /** How the task is doing, if that changed. */
  readonly state?: State;
  /** What the agent says about it, or a piece of its result if there is no `state`. */
  readonly text?: string;
  /** Whether the piece goes on with the last one. */
  readonly append?: boolean;
};

/** What a request can use of the run it is part of. Pass on what the `run` of your tool gets. */
export type SendContext = {
  /** Cancels the task of the agent too, unless the run only goes on in another process. */
  readonly signal?: AbortSignal;
  /** Gets each {@link Update}. */
  readonly emit?: (data: unknown) => void;
  /** Keeps which task was begun, so that a run which goes on after a crash finds it again. */
  readonly step?: <TData>(work: () => Promise<TData>) => Promise<TData>;
  /** Pauses the run when the agent asks something. Without it, that is an error. */
  readonly ask?: (question: Question, schema: Schema) => Promise<unknown>;
  /** A conversation to go on with, from `context` of an earlier result. Never take it from a model. */
  readonly context?: string;
};

/** What `client.tool` takes. */
export type ToolOptions = {
  /**
   * Asks a person before each request: always, never, or when the function returns true. You must
   * choose, because the text leaves your system.
   */
  readonly approve: Approve<Request, Record<never, never>>;
} & Pick<AgentTool, 'retry' | 'timeout' | 'background'>;

type Request = { readonly prompt: string };

/** An agent of someone else as a tool. */
export type AgentTool = Tool<Record<never, never>, never, Schema<Request>, Result>;

/** An agent that runs somewhere else. Returned by {@link createClient}. */
export type Client = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /**
   * Makes a tool for an agent, a workflow or an app. Its model reads your name and description, and
   * nothing of the card. Each request begins a new conversation.
   *
   * @example
   * ```ts
   * const helper = agent({ ...rest, tools: { travel: travel.tool({ approve: false }) } });
   * ```
   */
  readonly tool: (opts: ToolOptions) => AgentTool;
  /**
   * Sends a request and waits for the result. Use it in a tool of your own, to choose what is sent
   * or to go on with a conversation. Rejects with a {@link ConnectionError} or {@link RemoteError}.
   *
   * @example
   * ```ts
   * run: async ({ input, deps, ...ctx }) => deps.travel.send(`A trip to ${input.city}`, ctx),
   * ```
   */
  readonly send: (prompt: string, ctx?: SendContext) => Promise<Result>;
  /** Reads what the agent says about itself. */
  readonly card: (signal?: AbortSignal) => Promise<AgentCard>;
  /** Rejects if the agent gives no answer, or cannot be used. For `checks` of `start`. */
  readonly check: (signal?: AbortSignal) => Promise<void>;
};

import type { FileBlock, Logger, Message, Run, Schema, TextBlock, Tool } from '@lyen/core';
import type { AuthProvider, OAuthClientProvider } from '@modelcontextprotocol/client';
import type { Result } from '#src/content';

/** A server that is reached over HTTP. */
export type RemoteServer = {
  readonly url: string | URL;
  /**
   * Sent with each request to this server, and never to another one. Pass a
   * function if they change, such as a token that is renewed.
   */
  readonly headers?:
    | Readonly<Record<string, string>>
    | (() => Readonly<Record<string, string>> | Promise<Readonly<Record<string, string>>>);
  /** Signs in: a function that gives a token, or an OAuth provider of the MCP SDK. */
  readonly auth?: AuthProvider | OAuthClientProvider;
  /** Used for all requests, also those of `auth`. Use it for a proxy, or to allow only some hosts. */
  readonly fetch?: (url: string | URL, init?: RequestInit) => Promise<Response>;
};

/** A server that is a program on this machine. It runs with your rights, not in a sandbox. */
export type LocalServer = {
  readonly command: string;
  readonly args?: readonly string[];
  /** Added to the few variables that it gets, such as `PATH` and `HOME`. It does not see your others. */
  readonly env?: Readonly<Record<string, string>>;
  readonly cwd?: string;
};

/** What {@link createClient} takes. */
export type ClientOptions = {
  /** Begins the name of each tool, so that those of two servers never clash. Letters, digits, `-` and `_`. */
  readonly id: string;
  /** What people see. */
  readonly name: string;
  /** What the server is for. */
  readonly description: string;
  readonly server: RemoteServer | LocalServer;
  /** Your Pino logger. */
  readonly log: Logger;
  /** Milliseconds for each request. One minute by default. */
  readonly timeout?: number;
  /** Milliseconds for which a list of tools is used again, if the server does not say. One minute by default. */
  readonly keep?: number;
  /**
   * Milliseconds without a request after which the connection is closed. The
   * next request opens a new one. Five minutes for a remote server by default.
   * A local one stays, unless this is set.
   */
  readonly idle?: number;
  /** The most that one message of the server can hold, in bytes. 10 MB by default. */
  readonly max?: number;
};

/**
 * What a tool of a server says about itself. These are claims of the server.
 * Do not decide from them whether a call is safe, unless you trust it.
 */
export type Hints = {
  readonly readonly?: boolean;
  readonly destructive?: boolean;
  readonly idempotent?: boolean;
  readonly open?: boolean;
};

/** A tool as the server describes it. */
export type ToolInfo = {
  /** Its name on the server. */
  readonly tool: string;
  readonly name: string;
  readonly description: string;
  readonly hints: Hints;
};

/** The input of a tool whose schema is only known when the app runs. */
export type Args = Readonly<Record<string, unknown>>;

/** A tool of a server, made for Lyen. */
export type RemoteTool = Tool<Record<never, never>, never, Schema<Args>, Result>;

/** Settings of one request. */
export type RequestOptions = {
  readonly signal?: AbortSignal;
};

/** What `client.tools` takes. */
export type ToolsOptions = {
  /**
   * Asks a person before a call: always, never, or when the function returns
   * true. You must choose, because the server can add tools at any time.
   */
  readonly approve:
    | boolean
    | ((ctx: {
        readonly tool: ToolInfo;
        readonly input: Args;
        readonly run: Run;
        readonly signal: AbortSignal;
      }) => boolean | Promise<boolean>);
  /** The tools to take, by their names on the server or by a function. All by default. */
  readonly only?: readonly string[] | ((tool: ToolInfo) => boolean);
  /** Gives no tools, and logs why, when the server gives no answer. Without it, that is an error. */
  readonly optional?: boolean;
} & RequestOptions;

/**
 * What a call can use of the run it is part of. Pass on what the `run` function
 * of your tool gets.
 */
export type CallContext = {
  readonly signal?: AbortSignal;
  /** Gets the progress that the server reports, as `{ type: "progress", ... }`. */
  readonly emit?: (data: unknown) => void;
  /** Keeps a finished call, so that it is not repeated when the run goes on. */
  readonly step?: <TData>(work: () => Promise<TData>) => Promise<TData>;
  /** Pauses the run when the server asks the user something. Without it, that is an error. */
  readonly ask?: (question: Question, schema: Schema<Answer>) => Promise<Answer>;
};

/**
 * What a server wants to know from the user. The run pauses with it. Show who
 * asks: the text is from the server, not from you.
 */
export type Question = {
  readonly type: 'mcp';
  /** The id of the client. */
  readonly server: string;
  readonly tool: string;
  readonly message: string;
  /** A JSON Schema of the values to fill in. */
  readonly form?: unknown;
  /** A page to open instead. Ask before you open it, and show the whole address. */
  readonly url?: string;
};

/** The answer to a {@link Question}, for `app.resume`. */
export type Answer = {
  readonly action: 'accept' | 'decline' | 'cancel';
  /** The values, if there is a `form` and the user accepts. */
  readonly content?: Readonly<Record<string, string | number | boolean | readonly string[]>>;
};

/** A document or other data that a server offers. */
export type ResourceInfo = {
  readonly uri: string;
  readonly name: string;
  readonly description?: string;
  readonly media?: string;
};

/** A prompt that a server offers. */
export type PromptInfo = {
  /** Its name on the server. */
  readonly prompt: string;
  readonly name: string;
  readonly description?: string;
  readonly args: readonly { readonly name: string; readonly required: boolean }[];
};

/** A connection to one server. Returned by {@link createClient}. */
export type Client = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /**
   * Gives the tools of the server, for `tools` or `extra` of an agent. Their
   * names begin with the id of the client. Rejects with a {@link ConnectionError}
   * if the server gives no answer.
   *
   * @example
   * ```ts
   * extra: async ({ deps }) => ({ tools: await deps.github.tools({ approve: true }) }),
   * ```
   */
  readonly tools: (opts: ToolsOptions) => Promise<Readonly<Record<string, RemoteTool>>>;
  /**
   * Calls one tool. Use it in a tool of your own, whose input you know: then the
   * model reads your description and your schema, which the server cannot change.
   * With `output`, the structured result is checked and returned. Rejects with a
   * {@link RemoteError} if the tool fails.
   *
   * @example
   * ```ts
   * run: async ({ input, deps, ...ctx }) =>
   *   deps.github.call("create_issue", input, { ...ctx, output: z.object({ url: z.string() }) }),
   * ```
   */
  readonly call: {
    <TData>(
      tool: string,
      input: Args,
      ctx: CallContext & { readonly output: Schema<unknown, TData> },
    ): Promise<TData>;
    (tool: string, input: Args, ctx?: CallContext): Promise<Result>;
  };
  /** Lists the tools as the server describes them, for example to choose some. */
  readonly list: (opts?: RequestOptions) => Promise<readonly ToolInfo[]>;
  /** Lists what can be read. Addresses with variables are left out. */
  readonly resources: (opts?: RequestOptions) => Promise<readonly ResourceInfo[]>;
  /** Reads a resource, which can have several parts. */
  readonly read: (
    uri: string,
    opts?: RequestOptions,
  ) => Promise<readonly (TextBlock | FileBlock)[]>;
  readonly prompts: (opts?: RequestOptions) => Promise<readonly PromptInfo[]>;
  /** Fills in a prompt. The messages are from the server, so let a person choose when to use them. */
  readonly prompt: (
    prompt: string,
    args?: Readonly<Record<string, string>>,
    opts?: RequestOptions,
  ) => Promise<readonly Message[]>;
  /** Rejects if the server gives no answer. For `checks` of `start`. */
  readonly check: (signal?: AbortSignal) => Promise<void>;
  /**
   * Ends a sign-in with OAuth. Pass the query of the address that the user came
   * back to, after you have compared its `state`.
   */
  readonly finish: (query: URLSearchParams) => Promise<void>;
  /** Ends the connection, and the program of a local server. Call it when your app ends. */
  readonly close: () => Promise<void>;
} & AsyncDisposable;

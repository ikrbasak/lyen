import type { Writable } from 'node:stream';
import type { App, Logger, Memory, QueueOptions, Store, Tools } from '@lyen/core';
import type { Data } from '#src/data';

/** A conversation in an editor. */
export type Session = {
  readonly id: string;
  /** The folder that the person works in, as an absolute path. */
  readonly cwd: string;
  /**
   * The MCP servers that the person has set up in the editor, as the protocol describes them. They
   * are not used by themselves. The format was not checked.
   */
  readonly servers: readonly Data[];
};

/** What kind of work a tool does. Editors choose an icon by it. */
export type Kind =
  | 'read'
  | 'edit'
  | 'delete'
  | 'move'
  | 'search'
  | 'execute'
  | 'think'
  | 'fetch'
  | 'other';

/** A change of a file, which editors show line by line. */
export type Diff = {
  /** An absolute path. */
  readonly path: string;
  /** The text before. Left out for a new file. */
  readonly before?: string;
  readonly after: string;
};

/** A call of a tool, as the editor is about to show it. */
export type ToolCall = {
  /** The key of the tool. */
  readonly tool: string;
  readonly input: unknown;
  /** What it returned, once it has. */
  readonly data?: unknown;
};

/** How an editor shows a call. What is left out has its usual look. */
export type Look = {
  /** The key of the tool by default. */
  readonly title?: string;
  readonly kind?: Kind;
  /** The files it is about, as absolute paths, so that the editor can follow. */
  readonly files?: readonly { readonly path: string; readonly line?: number }[];
  /** What to show of it. By default the result, as a text. */
  readonly content?: readonly (string | Diff)[];
};

/** What every server needs to know, whatever its agent needs. */
export type Settings = {
  /** Names the server in the store. Must stay the same. */
  readonly id: string;
  /** What the editor shows. */
  readonly name: string;
  /** What the agent is for. */
  readonly description: string;
  /** The version of the agent. `1.0.0` by default. */
  readonly version?: string;
  /** The store of the app, which keeps the list of sessions. */
  readonly store: Store;
  /** The memory of the agent, which keeps what was said. */
  readonly memory: Memory;
  /** Your Pino logger. It must not write to the output that the editor reads. */
  readonly log: Logger;
  /** Chooses how the editor shows a call of a tool. Called when it starts, and when it ends. */
  readonly look?: (call: ToolCall) => Look | undefined;
  /**
   * Turns what a person typed into the answer to a question of a tool. The text itself by default.
   * It is not used for approvals.
   */
  readonly answer?: (question: unknown, text: string) => unknown;
  /** Tells the person why a request failed. Without a text, they only learn that it did. */
  readonly explain?: (error: string) => string | undefined;
  /** The media types of files that the agent takes. Pictures and PDF by default. */
  readonly files?: readonly string[];
  /** The most bytes of one message of the editor. 10 MB by default. */
  readonly max?: number;
};

/** The part of the context that one agent needs. */
export type Own<TContext, TTool extends Tools<never>[string]> = Pick<
  TContext,
  keyof TContext & TTool['needs'][number]
>;

/** What {@link createServer} takes. `context` is only asked for if the agent needs one. */
export type ServerOptions<TContext> = Settings &
  ([keyof TContext] extends [never]
    ? { readonly context?: never }
    : {
        /**
         * Gives what the agent needs for a session, such as its folder. Called for each request. It
         * is saved with the run, so keep secrets out of it.
         */
        readonly context: (session: Session) => TContext | Promise<TContext>;
      });

/** How an editor is connected. */
export type Connection = {
  /** What the editor writes, such as `process.stdin`. */
  readonly input: AsyncIterable<Uint8Array | string>;
  /** What the editor reads, such as `process.stdout`. Nothing else may write to it. */
  readonly output: Writable;
  /** Ends the connection. */
  readonly signal?: AbortSignal;
  /**
   * Who uses the editor, if several people can connect. They never see the sessions of each other.
   * Take it from your own sign-in.
   */
  readonly user?: string;
};

/** An agent of an app that editors can use. */
export type Server = {
  /**
   * Talks to one editor until it closes the connection. Then all that it was waiting for is stopped.
   * The app needs a worker.
   *
   * @example
   * ```ts
   * const worker = app.work();
   * await server.serve({ input: process.stdin, output: process.stdout });
   * await worker.stop();
   * ```
   */
  readonly serve: (connection: Connection) => Promise<void>;
};

type Bag = Readonly<Record<string, unknown>>;
type Loose = App<Tools<never>, Bag>;

/** What a server calls of an app, once its types no longer matter. */
export type Runner = {
  // A method, because `createServer` has checked the name and the context.
  queue(
    name: string,
    input: unknown,
    opts: QueueOptions & { readonly context?: Bag },
  ): Promise<string>;
  readonly follow: Loose['follow'];
  readonly result: Loose['result'];
} & Pick<Loose, 'answer' | 'stop'>;

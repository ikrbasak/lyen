import type { Event, Logger, More, Schema, Store, Tools } from '@lyen/core';
import type { Hints } from '#src/options';

type None = Record<never, never>;

/** Some of the tools, agents and workflows of an app, under the names they have in it. */
export type Offer<TTools> = { readonly [TName in keyof TTools]?: TTools[TName] };

/** Data that clients can read at an address. */
export type Offered<TTool> = {
  /** The tool that reads it. The parts of the address are its input. */
  readonly tool: TTool;
  /** The address, such as `shop://me`, or a pattern such as `shop://orders/{id}`. */
  readonly uri: string;
  /** Its media type. Defaults to JSON, or plain text if the tool returns a text. */
  readonly media?: string;
};

/** The resources that a server can offer. */
export type OfferedResources<TTools> = {
  readonly [TName in keyof TTools]?: Offered<TTools[TName]>;
};

/** A question that a run waits with. */
export type Asked = {
  /** The tool that the client called. */
  readonly tool: string;
  /** What a tool has passed to `ask`. */
  readonly question: unknown;
};

/** How to ask a question of a tool in the client. */
export type Form = {
  readonly message: string;
  /** An object of plain values. The answer is checked against it. */
  readonly schema: Schema;
  /** The field that is the answer. Defaults to the whole object. */
  readonly field?: string;
};

/** Which questions the caller may answer, and how that is kept safe. */
export type AskOptions<TName> = {
  /**
   * The tools whose approvals and questions go to the caller. Whoever calls the
   * tool then also approves it, so leave out what someone else must approve.
   */
  readonly tools: readonly TName[];
  /**
   * Signs what the client keeps while its user thinks. At least 32 bytes, secret,
   * and the same in every process that answers requests.
   */
  readonly key: string | Uint8Array;
  /**
   * The store of the app, or another one that all processes share. It makes sure
   * that two answers at the same moment cannot both count.
   */
  readonly store: Store;
  /** Milliseconds that a question can be answered. Defaults to 10 minutes. */
  readonly expires?: number;
  /** Turns a question of a tool into a form. Without one, only approvals are asked. */
  readonly form?: (asked: Asked) => Form | undefined;
};

/** What the tools of a server need from each request. */
export type Wanted<TContext, TOffer, TPrompts, TResources> = Pick<
  TContext,
  keyof TContext &
    (
      | Needed<TOffer[keyof TOffer]>
      | Needed<TPrompts[keyof TPrompts]>
      | Needed<Read<TResources[keyof TResources]>>
    )
>;

type Needed<TTool> = TTool extends { readonly needs: readonly (infer TKey)[] } ? TKey : never;
type Read<TItem> = TItem extends { readonly tool: infer TTool } ? TTool : never;

type Unknown<TOffer, TTools> = [Exclude<keyof TOffer, keyof TTools>] extends [never]
  ? unknown
  : { readonly 'The app has no tool with this name': Exclude<keyof TOffer, keyof TTools> };

/** What {@link createServer} takes. */
export type ServerOptions<
  TTools extends Tools<never>,
  TOffer extends Offer<TTools> = None,
  TPrompts extends Offer<TTools> = None,
  TResources extends OfferedResources<TTools> = None,
> = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** The version of your server. Defaults to `1.0.0`. */
  readonly version?: string;
  /** Tells the model of the client how to use the server. */
  readonly instructions?: string;
  /** Gets every error, also what clients are not told. */
  readonly log: Logger;
  /** The tools that clients can call. Nothing else of the app can be reached. */
  readonly tools?: TOffer;
  /** What clients can read. */
  readonly resources?: TResources;
  /** Tools that return a text for the user of a client to start with. All their inputs must be texts. */
  readonly prompts?: TPrompts;
  /** What a tool does to the world, for clients that decide by it. */
  readonly hints?: { readonly [TName in keyof TOffer]?: Hints };
  /** Lets the caller answer. Without it, runs that ask wait for `app.resume`. */
  readonly ask?: AskOptions<keyof TOffer & string>;
  /** The host names that requests may be for, without a port. Set it if your own server does not check that. */
  readonly hosts?: readonly string[];
  /** The host names of web pages that may send requests. Defaults to none. */
  readonly origins?: readonly string[];
  /** Tells the client why a tool failed. Without a text, it only learns that it did. */
  readonly explain?: (error: unknown) => string | undefined;
  /** Says what to report of an event of a run. Defaults to a count without words. */
  readonly progress?: (event: Event) => string | undefined;
} & Unknown<TOffer & TPrompts & TResources, TTools>;

/** What `fetch` of a server takes besides the request. */
export type FetchOptions = {
  /**
   * Who sends the request, as your own sign-in found out. Required with `ask`, so
   * that nobody can answer for someone else.
   */
  readonly caller?: string;
};

/** A server that is connected to the program that started it. */
export type Local = { readonly close: () => Promise<void> } & AsyncDisposable;

/** An MCP server of an app. */
export type Server<TContext = None> = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /**
   * Answers one web request. It does not check who sends it: do that first, and
   * pass on what you found out in `context` and `caller`.
   *
   * @example
   * ```ts
   * const user = await signin(request);
   * return user
   *   ? server.fetch(request, { context: { user }, caller: user.id })
   *   : new Response("Sign in first", { status: 401 });
   * ```
   */
  readonly fetch: (request: Request, ...more: More<TContext, FetchOptions>) => Promise<Response>;
  /**
   * Answers the program that started this process, over its input and output. Do
   * not write anything else to the output, so send your log to a file or to
   * `stderr`.
   *
   * @example
   * ```ts
   * await server.stdio();
   * ```
   */
  readonly stdio: (...more: More<TContext, None>) => Promise<Local>;
};

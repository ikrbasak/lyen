import type { Json, RefusedError } from '#src/json';

/**
 * Who can be asked: OpenAI with its Responses API, a server that copies its Chat Completions,
 * Anthropic, or Google.
 */
export type Api = 'openai' | 'compatible' | 'anthropic' | 'google';

export const apis: readonly Api[] = ['openai', 'compatible', 'anthropic', 'google'];

/** A piece of an answer. Each provider writes it its own way. */
export type Say =
  | { readonly text: string }
  /** Thoughts, with a signature or an encrypted part that has to come back. */
  | { readonly think: string }
  /** Thoughts that nobody can read. Only Anthropic sends them. */
  | { readonly secret: string }
  /** A tool to call. `raw` is sent as the arguments even if it is not JSON. */
  | { readonly call: string; readonly input?: Json; readonly raw?: string; readonly id?: string }
  | { readonly refuse: string };

/** What went wrong at the provider. */
export type Trouble = 'busy' | 'broken' | 'overloaded' | 'full' | 'key';

export type Tokens = {
  readonly input: number;
  readonly output: number;
  readonly cached: number;
  readonly written: number;
};

/** What a server answers to one request. */
export type Answer = {
  readonly say?: readonly Say[];
  readonly end?: 'length' | 'filter';
  readonly usage?: Partial<Tokens>;
  /** An error instead of an answer. */
  readonly fail?: Trouble;
  /** Headers of the answer, such as `retry-after`. */
  readonly headers?: Readonly<Record<string, string>>;
  /**
   * What happens after `say` and before the end. `drop` and `close` do it in the middle of an event:
   * one breaks the connection, the other ends the response as if all was sent. `hold` waits until
   * the client goes away. Anything else is an error in the stream.
   */
  readonly cut?: 'drop' | 'close' | 'hold' | Trouble;
  /** How many bytes are sent at a time. Everything at once if it is not set. */
  readonly bytes?: number;
};

export type Received = {
  readonly path: string;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  readonly body: Json;
};

/** Answers in order, or a function for clients that ask at the same time. */
export type Script = readonly Answer[] | ((req: Received, at: number) => Answer);

/** What is known about a thought or an item that was sent. */
export type Kept = Readonly<Record<string, string | undefined>>;

/** What a server remembers from its own answers, to check what comes back. */
export type Seen = {
  readonly id: (prefix: string) => string;
  /** Thoughts and items by their signature or id. */
  readonly kept: Map<string, Kept>;
};

export type Reply = {
  readonly status: number;
  readonly body: Json;
  readonly headers?: Readonly<Record<string, string>>;
};

/** The events of an answer: those before the end, and the end. */
export type Written = { readonly body: readonly string[]; readonly close: readonly string[] };

/** How one provider talks. */
export type Dialect = {
  readonly fits: (path: string) => boolean;
  /** Throws a `RefusedError` if the provider would not take the request. */
  readonly check: (req: Received, seen: Seen) => void;
  readonly write: (answer: Answer, req: Received, seen: Seen) => Written;
  readonly refuse: (error: RefusedError) => Reply;
  readonly fail: (why: Trouble) => Reply;
  /** The event for an error in a stream. */
  readonly late: (why: Trouble) => string;
};

export const usual: Tokens = { input: 20, output: 10, cached: 0, written: 0 };

// The way a model writes: a few letters at a time, but never half of one.
export function pieces(text: string): readonly string[] {
  return text.match(/.{1,4}/gsu) ?? [];
}

export function rawof(say: { readonly input?: Json; readonly raw?: string }): string {
  return say.raw ?? JSON.stringify(say.input ?? {});
}

export function event(data: Json): string {
  return `event: ${String(data.type)}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function line(data: Json): string {
  return `data: ${JSON.stringify(data)}\n\n`;
}

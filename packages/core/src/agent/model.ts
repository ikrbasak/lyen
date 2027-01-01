import type { CallBlock, FileBlock, HostedResult, Message, SourceBlock } from '#src/agent/message';

/** Token counts of one or more model calls. */
export type Usage = {
  readonly input: number;
  readonly output: number;
  /** The part of `input` that was read from a cache. */
  readonly cached: number;
  /** The part of `input` that was written to a cache, if the provider says so. */
  readonly written?: number;
  /** What it cost, if the model has a price. Calls of models without one are not in it. */
  readonly cost?: number;
};

/** Why a model stopped. */
export type Reason = 'stop' | 'length' | 'filter' | 'calls' | 'error' | 'other';

/** A tool as a model sees it. */
export type ToolSpec = {
  readonly name: string;
  readonly description: string;
  /** JSON Schema, draft 7. */
  readonly input: Readonly<Record<string, unknown>>;
};

/**
 * A tool that the provider of a model runs, such as a web search. An adapter
 * package makes these, for example `hosted` of `@lyen/ai-sdk`. Lyen never runs
 * one, so only an agent can have it, in `hosted`.
 */
export type HostedTool = {
  /** Which tool it is, in the words of its provider, such as `openai.web_search`. */
  readonly kind: string;
  /** Its settings, passed on as they are. */
  readonly args: Readonly<Record<string, unknown>>;
  /** The providers that can run it. Models of others do not see it. */
  readonly providers: readonly string[];
  /** Whether its result can come in a later answer than the call. */
  readonly late?: boolean;
};

/** A {@link HostedTool} with the name that the model calls it by. */
export type HostedSpec = HostedTool & { readonly name: string };

/** Which tools a model may call. */
export type Choice = 'auto' | 'none' | 'required' | { readonly tool: string };

/** Settings that most models understand. */
export type Settings = {
  /** Many newer models have a fixed one and ignore this, which the log then says. */
  readonly temperature?: number;
  /** The most tokens to write in one step. */
  readonly tokens?: number;
  readonly stop?: readonly string[];
  readonly seed?: number;
  readonly reasoning?: 'none' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  /** Settings for one provider, passed on as they are. */
  readonly extra?: Readonly<Record<string, unknown>>;
};

/** Everything a model gets for one step. */
export type ModelRequest = {
  readonly messages: readonly Message[];
  readonly tools: readonly ToolSpec[];
  /** The tools that the provider runs, if there are any. */
  readonly hosted?: readonly HostedSpec[];
  readonly choice: Choice;
  /** The JSON Schema that the answer must follow. */
  readonly format: Readonly<Record<string, unknown>> | undefined;
  readonly settings: Settings;
  readonly signal: AbortSignal;
};

/** A piece of a model's answer, in the order it was written. */
export type ModelPart =
  | {
      readonly type: 'text' | 'reasoning';
      readonly text: string;
      /** Which text this is a piece of. A new one begins a new block. */
      readonly block?: string;
      readonly meta?: unknown;
    }
  | CallBlock
  | HostedResult
  | SourceBlock
  | FileBlock
  /** What the model ignored or changed in the request. It is written to the log of the app. */
  | { readonly type: 'warning'; readonly text: string }
  | { readonly type: 'finish'; readonly reason: Reason; readonly usage: Usage };

/**
 * A language model. An adapter package provides these. `stream` must end with a
 * `finish` part, and throws if the provider fails: a `ContextError` if the
 * request is too long, so that an agent can shorten it.
 *
 * @example
 * ```ts
 * const echo: Model = {
 *   id: "echo",
 *   async *stream({ messages }) {
 *     yield { type: "text", text: `${messages.length} messages` };
 *     yield { type: "finish", reason: "stop", usage: { input: 0, output: 0, cached: 0 } };
 *   },
 * };
 * ```
 */
export type Model = {
  readonly id: string;
  stream(req: ModelRequest): AsyncIterable<ModelPart>;
};

/** One scripted answer of a {@link mockModel}: a text, or the tools to call. */
export type Turn = string | readonly { readonly name: string; readonly input: unknown }[];

/** A model for tests. `requests` holds what it was asked, in order. */
export type MockModel = {
  readonly requests: readonly ModelRequest[];
} & Model;

/**
 * Creates a model that gives scripted answers, for testing agents without a
 * provider. Each step takes the next turn, and running out of turns throws.
 *
 * @param turns - The answers, or a function that makes one from the request.
 * @returns A model that records its requests.
 *
 * @example
 * ```ts
 * const model = mockModel([[{ name: "user", input: { id: "1" } }], "Ada is user 1."]);
 * ```
 */
export function mockModel(turns: readonly (Turn | ((req: ModelRequest) => Turn))[]): MockModel {
  const requests: ModelRequest[] = [];
  const model: MockModel = {
    id: 'mock',
    requests,
    async *stream(req) {
      const script = turns[requests.length];
      requests.push(req);
      if (script === undefined) {
        throw new Error(`The mock model has no turn ${requests.length}`);
      }
      const turn = typeof script === 'function' ? script(req) : script;
      const usage: Usage = { input: 10, output: 5, cached: 0 };
      if (typeof turn === 'string') {
        // In words, so that tests see more than one part.
        for (const text of turn.split(/(?<= )/u)) {
          yield { type: 'text', text };
        }
        yield { type: 'finish', reason: 'stop', usage };
        return;
      }
      for (const [at, call] of turn.entries()) {
        yield { type: 'call', id: `${requests.length}-${at}`, ...call };
      }
      yield { type: 'finish', reason: 'calls', usage };
    },
  };
  return model;
}

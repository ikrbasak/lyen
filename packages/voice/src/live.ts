import type { ModelPart, ModelRequest, Sound } from '@lyen/core';

/**
 * What a live session tells.
 *
 * - `speech`: the person has begun to talk.
 * - `said`: the person has said this. It comes once for each `speech`, in order, and `text` is empty
 *   if nothing could be understood.
 * - `closed`: the connection is lost.
 */
export type LiveEvent =
  | { readonly type: 'speech' }
  | { readonly type: 'said'; readonly text: string }
  | { readonly type: 'closed'; readonly error: unknown };

/**
 * A piece of an answer: that of any model, or its sound, which lasts `ms` milliseconds.
 *
 * `text` is for sound that is made from whole sentences: the words that begin with this piece, or an
 * empty text if it goes on with the last ones. Such sound waits until the agent has let all of its
 * words through. Together the texts must be the text of the answer. Leave it out if sound and text
 * come side by side.
 */
export type LivePart =
  | ModelPart
  | ({ readonly type: 'sound'; readonly ms: number; readonly text?: string } & Sound);

/** An open connection to a model that hears and speaks. */
export type LiveSession = {
  /** Takes what the microphone of the person hears, also while the model speaks. */
  readonly send: (data: Uint8Array) => void;
  /**
   * Answers a request as the `stream` of a model does, and says the text too. It must never answer
   * without being asked, because then no agent would check what it says and does.
   *
   * `messages` is the whole conversation, as the agent wants it: shortened, changed by guards, and
   * only with what the person heard. The model must not know more than that, apart from what the
   * person says meanwhile.
   */
  readonly answer: (req: ModelRequest) => AsyncIterable<LivePart>;
  readonly close: () => void;
};

/**
 * Connects to a model that hears and speaks, such as {@link realtime} or {@link voiced}. Write one to use another
 * provider with {@link createCall}.
 *
 * @example
 * ```ts
 * const mine: Live = {
 *   id: "mine",
 *   open: async ({ signal, on }) => {
 *     const socket = await connect(signal);
 *     socket.on("speech", () => on({ type: "speech" }));
 *     return { send: socket.audio, answer: (req) => ask(socket, req), close: socket.close };
 *   },
 * };
 * ```
 */
export type Live = {
  readonly id: string;
  /** Resolves once the model can hear. */
  readonly open: (opts: {
    /** Ends the connection, also while it is being made. */
    readonly signal: AbortSignal;
    readonly on: (event: LiveEvent) => void;
  }) => Promise<LiveSession>;
};

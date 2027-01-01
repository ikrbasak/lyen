import type { Model } from '@lyen/core';
import type { Piece } from '#src/ahead';
import type { Thread } from '#src/keep';
import type { Live } from '#src/live';
import type { Answer, Running } from '#src/source';

/** What a run needs to answer in a call. */
export type Turn = {
  /** The model that hears and speaks. Pass it to the run in its `context`. */
  readonly voice: Model;
  /** Stops the run when the person interrupts it. Pass it on. */
  readonly signal: AbortSignal;
};

/** Settings for {@link createCall}. */
export type CallOptions = {
  readonly live: Live;
  /** Starts a run with what the person said. */
  readonly reply: (turn: Turn & { readonly text: string }) => Running<Answer>;
  /** The conversation, if the agent has a memory. Without it, unheard text is taken for said. */
  readonly thread?: Omit<Thread, 'run'>;
  /** Ends the call when it aborts. */
  readonly signal?: AbortSignal;
};

/**
 * Something that happens in a call.
 *
 * - `said`: the person has said this.
 * - `sound`: the agent says this. Pass it to the player at once.
 * - `interrupted`: the person talks. Stop the player, and throw away what it has not played.
 * - `paused`: the run waits for a person. Ask, and go on with `run` of the call.
 * - `failed`: the run failed. The call goes on.
 */
export type CallPart =
  | { readonly type: 'said'; readonly text: string }
  | ({ readonly type: 'sound' } & Piece)
  | { readonly type: 'interrupted' }
  | { readonly type: 'paused'; readonly run: string; readonly question: unknown }
  | { readonly type: 'failed'; readonly error: unknown };

/**
 * A live conversation. Read it once with `for await`, without waiting in the loop for the player.
 * The loop throws if the connection is lost, and leaving it ends the call.
 */
export type Call = {
  /** Takes what the microphone hears. Send all of it, also silence, and while the agent talks. */
  readonly send: (data: Uint8Array) => void;
  /**
   * Starts a run that no one has asked for aloud, such as a greeting, or a paused run that goes on.
   * A run that is active is stopped first. For a run that does not stream, pass its id as `run`.
   *
   * @example
   * ```ts
   * await call.run(
   *   ({ voice, signal }) => app.resume("chat", id, true, { signal, context: { voice } }),
   *   { run: id },
   * );
   * ```
   */
  readonly run: (
    start: (turn: Turn) => Running<Answer>,
    opts?: { readonly run?: string },
  ) => Promise<void>;
  /** Ends the call and the active run. Resolves once the conversation is saved. */
  readonly close: () => Promise<void>;
} & AsyncIterable<CallPart>;

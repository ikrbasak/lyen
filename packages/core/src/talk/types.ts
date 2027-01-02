import type { Author, FileBlock, Message, TextBlock } from '#src/agent/message';
import type { prompt } from '#src/agent/prompt';
import type { Event } from '#src/run/scope';
import type { Tags } from '#src/service/trace';
import type { Tools } from '#src/tool/tools';

/** The names of the agents of an app. Only agents can hold a conversation. */
export type Talkers<TTools extends Tools<never>> = {
  [TName in keyof TTools]: TTools[TName]['input'] extends typeof prompt ? TName : never;
}[keyof TTools];

/** Which conversation, and whose. */
export type Talking = {
  readonly thread: string;
  /** The person it belongs to. Required once the conversation has one. */
  readonly user?: string;
};

/** Something that a person says in a conversation. */
export type Line = {
  /** A text, or parts such as pictures. */
  readonly prompt: string | readonly (TextBlock | FileBlock)[];
  /**
   * Who says it, if several people talk in the conversation. `user` is then what they share, such
   * as the channel. The model reads the id and the name.
   */
  readonly author?: Author;
} & Talking;

/** What a message does if the agent is at work. */
export type Busy = 'join' | 'wait' | 'stop';

/** Settings for `app.say`. */
export type SayOptions = {
  /** Your id of the message. One that comes again in this conversation is not handled again. */
  readonly id?: string;
  /**
   * What to do if a run is active in the conversation:
   *
   * - `join`, the default: the run reads the message before its next step.
   * - `wait`: the message gets a run of its own, after the active one.
   * - `stop`: the run is interrupted, and goes on with the message. Open tool calls and questions
   *   are given up.
   *
   * A message never overtakes an earlier one, unless that waits and this one stops the run: then
   * the run reads both. A run only reads messages for the same agent with the same `user` and
   * `context`. All others wait.
   */
  readonly busy?: Busy;
  /**
   * Milliseconds to wait for more messages if this one starts a run. It reads those that come
   * meanwhile too, and answers them together.
   */
  readonly delay?: number;
  /**
   * Labels for traces, such as the plan of a customer or an experiment. They are sent as they are,
   * so leave out personal data. Only those of the
   * message that starts a run count.
   */
  readonly tags?: Tags;
};

/** What `app.say` returns once a message is saved. */
export type Said = {
  /** The id of the message. */
  readonly id: string;
  /**
   * The run that is active now: a new one, or one that was at work. Without it, the message had
   * been handled before.
   */
  readonly run?: string;
  /**
   * What that run asks a person, if it is paused. A message is never taken as an answer: call
   * `app.answer` for that.
   */
  readonly question?: unknown;
};

/** Settings for `app.listen`. */
export type ListenOptions = {
  /** How many earlier turns to start with. 20 by default. */
  readonly last?: number;
  /** Ends the stream when it aborts. The conversation goes on. */
  readonly signal?: AbortSignal;
};

/**
 * Something that happens in a conversation. `run` is the id of the run it belongs to.
 *
 * - `message`: a whole message, with its `role`. Those of people have the `id` they were said with.
 * - `paused`: the run asks a person something, or sleeps until `until`.
 * - `ended`: the run is over. If it failed or was stopped, `error` says why.
 * - All others are events of the run while it works, as in `app.stream`.
 */
export type Heard = { readonly run: string } & (
  | Event
  | { readonly type: 'message'; readonly message: Message }
  | {
      readonly type: 'paused';
      readonly question: unknown;
      /** When it paused. Pass it to `app.answer`, so that the answer is for this question only. */
      readonly time: number;
      readonly until?: number | undefined;
    }
  | { readonly type: 'ended'; readonly error?: string }
);

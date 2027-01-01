import type { Author, Logger } from '@lyen/core';

/** Where a message is. Plain data, because it is saved. */
export type Place = {
  /** The channel, group or direct chat. */
  readonly channel: string;
  /** The thread in it, if the platform has threads and the message is in one. */
  readonly thread?: string;
  /** The address that answers go to, if the platform gives one with each message. */
  readonly url?: string;
};

/** Who wrote a message or pressed a button. */
export type Person = Author & {
  /** Whether it is a program. */
  readonly bot?: boolean;
  /** The phone number, if the platform has checked it and tells. The model does not get it. */
  readonly phone?: string;
};

/** A file that someone sent, which has not been downloaded. */
export type Attachment = {
  readonly id: string;
  readonly name: string;
  /** The media type, such as `image/png`. */
  readonly media: string;
  readonly size: number;
  /** Where the platform says that it is. Whoever downloads it must check the host. */
  readonly url?: string;
};

/** A message that someone wrote. Plain data, because it is saved. */
export type Incoming = {
  readonly type: 'message';
  /** The id that the platform gave it, unique in its channel. */
  readonly id: string;
  /** When it was written, as digits that sort. Only needed if later ids do not sort after earlier ones. */
  readonly time?: string;
  readonly place: Place;
  readonly author: Person;
  readonly text: string;
  /** Whether only this person and the bot read it. */
  readonly direct: boolean;
  /** Whether it is for the bot, for example because it names it. */
  readonly mentioned: boolean;
  /** The thread that an answer to it would open. */
  readonly root?: string;
  readonly files: readonly Attachment[];
};

/** A button that someone pressed. */
export type Click = {
  readonly type: 'click';
  readonly id: string;
  readonly author: Person;
  /** What {@link Button} had as its value. */
  readonly value: string;
};

/** What a request of a platform brings. */
export type Received = {
  readonly list: readonly (Incoming | Click)[];
  /** What the platform wants to hear: a `Response`, or data to send as JSON. An empty answer by default. */
  readonly reply?: unknown;
};

/** A button under a message. */
export type Button = {
  readonly label: string;
  /** At most 64 letters, digits and signs, which {@link Click} gives back. */
  readonly value: string;
  readonly style?: 'good' | 'bad';
};

/** A message to write. */
export type Post = {
  /** In Markdown, not longer than the `limit` of the platform. */
  readonly text: string;
  readonly buttons?: readonly Button[];
};

/** What a call to a platform gets besides its data. */
export type Call = {
  readonly signal: AbortSignal;
};

/** Which message to look for after a crash. */
export type Trace = {
  readonly key: string;
  /** When it was sent at the earliest, in milliseconds since 1970. */
  readonly since: number;
};

/**
 * A chat platform. `slack`, `teams`, `discord`, `telegram` and `whatsapp` make one; write your
 * own for any other.
 * Everything that comes in is checked here, and all errors of the platform are a `PlatformError`.
 *
 * @example
 * ```ts
 * const platform: Platform = slack({ token, secret, bot: 'U0LAN0Z89' });
 * ```
 */
export type Platform = {
  /** The most letters in one message. Longer answers are split. */
  readonly limit: number;
  /** Milliseconds between two updates of an answer that is being written. */
  readonly pace: number;
  /**
   * Checks who sent a request, from its raw body, and reads it. Must be quick. Rejects with a
   * `RequestError` if it is not from the platform. Never returns what the bot itself wrote.
   */
  receive: (request: Request) => Promise<Received>;
  /**
   * Holds a connection open, for a platform that sends messages that way. Runs until `signal`
   * aborts, and connects again by itself. Something has arrived once `push` resolves.
   */
  connect?: (line: {
    readonly push: (list: Received['list']) => Promise<void>;
    readonly signal: AbortSignal;
    readonly log: Logger;
  }) => Promise<void>;
  /**
   * Writes a message, and resolves to its id. `key` has at most 25 letters and is always the same
   * for the same message, so that the platform can refuse to write it twice.
   */
  send: (place: Place, post: Post, call: Call & { readonly key: string }) => Promise<string>;
  /** Changes a message. Without it, answers come whole. */
  edit?: (place: Place, id: string, post: Post, call: Call) => Promise<void>;
  /** Removes a message. */
  remove?: (place: Place, id: string, call: Call) => Promise<void>;
  /** Finds a message by the `key` it was sent with, when nobody knows whether it was written. */
  find?: (place: Place, trace: Trace, call: Call) => Promise<string | undefined>;
  /** Downloads a file, only from the hosts of the platform, and never more than `max` bytes. */
  load?: (file: Attachment, call: Call & { readonly max: number }) => Promise<Uint8Array>;
  /**
   * Shows that the agent works on a message, for a platform where answers come whole. If it fails,
   * nothing else does.
   */
  typing?: (place: Place, id: string, call: Call) => Promise<void>;
  /** Looks up the name of a person, if messages do not have it. */
  name?: (id: string, call: Call) => Promise<string | undefined>;
};

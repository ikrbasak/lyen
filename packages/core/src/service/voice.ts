/** Something to hear, or a piece of it. */
export type Sound = {
  readonly data: Uint8Array;
  /**
   * The media type, such as `audio/mpeg`. Raw sound is `audio/pcm;rate=24000`: whole numbers of 16
   * bits, the low byte first, in one channel.
   */
  readonly media: string;
};

/** What a person said, as a whole or while it is being said. */
export type Recording = {
  /** All of it, or the pieces as they come. */
  readonly data: Uint8Array | AsyncIterable<Uint8Array>;
  /** The media type, as in {@link Sound}. */
  readonly media: string;
};

/**
 * A model that turns text into sound. An adapter package provides these, for example `speaker` of
 * `@lyen/ai-sdk`. `speak` throws if the provider fails, and stops when `signal` aborts.
 *
 * @example
 * ```ts
 * const silent: Speaker = {
 *   id: "silent",
 *   async *speak() {
 *     yield { data: new Uint8Array(4800), media: "audio/pcm;rate=24000" };
 *   },
 * };
 * ```
 */
export type Speaker = {
  readonly id: string;
  /** Gives the pieces of the sound in order. Together they are one file. */
  speak(text: string, signal: AbortSignal): AsyncIterable<Sound>;
};

/**
 * A model that turns sound into text. An adapter package provides these, for example `listener` of
 * `@lyen/ai-sdk`.
 *
 * @example
 * ```ts
 * const fake: Listener = { id: "fake", listen: async () => "What is the weather?" };
 * ```
 */
export type Listener = {
  readonly id: string;
  /** Returns what was said, which is empty if nobody spoke. Rejects if the provider fails. */
  listen(recording: Recording, signal: AbortSignal): Promise<string>;
};

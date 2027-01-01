import { CutError } from '@lyen/core';
import type { Speaker, Stream } from '@lyen/core';
import { ahead } from '#src/ahead';
import type { Piece } from '#src/ahead';
import { cut } from '#src/keep';
import type { Thread } from '#src/keep';
import { sentences } from '#src/sentences';
import { isstream, written } from '#src/source';
import type { Answer, Running } from '#src/source';

/** Settings for {@link speak}. */
export type SpeakOptions = {
  readonly speaker: Speaker;
  /**
   * The conversation. With it, an answer that is over when the person interrupts is shortened to what
   * they heard. Without it, the model later takes all of it for said.
   */
  readonly thread?: Thread;
  /** Stops it when it aborts, like `stop`. */
  readonly signal?: AbortSignal;
};

/**
 * An answer that is read out. Read it once with `for await`, and play each piece before you take the
 * next. The loop throws if the speaker fails. That a run failed or waits for a person is told by
 * `result`, as in a stream.
 */
export type Speech<TData> = {
  /** What the run returns. */
  readonly result: Promise<TData>;
  /**
   * Stops the sound, the model and the tools, and resolves once the conversation is saved. Wait for
   * it before the next run in the same conversation. `heard` is how many pieces were played, for
   * players that get them all at once. Without it, each piece that the loop has taken counts. A
   * sentence counts as said once it has begun.
   */
  readonly stop: (heard?: number) => Promise<void>;
} & AsyncIterable<Piece>;

type Source = Running<Answer> | AsyncIterable<string>;

function isrun(from: Source): from is Running<Answer> {
  return from instanceof Promise || isstream(from);
}

async function resultof(from: Source): Promise<unknown> {
  if (isrun(from)) {
    return isstream(from) ? from.result : from;
  }
  return undefined;
}

/**
 * Reads the answer of an agent out while it is still being written. It is cut into sentences, and
 * the next ones are turned into sound while one is played. Takes any other text too.
 *
 * @param source - Starts the run. Pass the signal on, so that `stop` can end it.
 * @param opts - Who speaks, and in which conversation.
 * @returns The sound.
 *
 * @example
 * ```ts
 * const text = await ear.listen(recording, signal);
 * const speech = speak(
 *   (signal) => app.stream("chat", { prompt: text, thread: "t1" }, { signal }),
 *   { speaker: voice, thread: { memory, id: "t1" } },
 * );
 * button.on("press", () => void speech.stop());
 * for await (const { data } of speech) await play(data);
 * ```
 */
export function speak<TData extends Answer>(
  source: (signal: AbortSignal) => Stream<TData> | Promise<TData>,
  opts: SpeakOptions,
): Speech<TData>;
export function speak(
  source: (signal: AbortSignal) => AsyncIterable<string>,
  opts: SpeakOptions,
): Speech<undefined>;
export function speak(
  source: (signal: AbortSignal) => Source,
  { speaker, thread, signal }: SpeakOptions,
): Speech<unknown> {
  const halt = new AbortController();
  const from = source(halt.signal);
  const texts = isrun(from) ? written(from) : from;
  const given: string[] = [];
  const now: { over: boolean; stopped?: Promise<void> } = { over: false };

  async function end(heard: number): Promise<void> {
    if (now.over && heard >= given.length) {
      return;
    }
    const text = given.slice(0, heard).join('');
    if (isrun(from)) {
      await cut(from, halt, text, thread);
    } else {
      halt.abort(new CutError(text));
    }
  }
  async function stop(heard: number = given.length): Promise<void> {
    now.stopped ??= end(heard);
    return now.stopped;
  }
  async function* play(): AsyncGenerator<Piece> {
    try {
      for await (const piece of ahead(sentences(texts), { speaker, signal: halt.signal })) {
        given.push(piece.text);
        yield piece;
      }
      now.over = true;
    } catch (error) {
      // Once it was stopped, there is nothing more to say.
      if (!now.stopped) {
        throw error;
      }
    } finally {
      await (now.over ? undefined : stop());
    }
  }

  const result = resultof(from);
  // A caller may only play the sound, so an unread failure is not a crash.
  void Promise.allSettled([result]);
  function quit(): void {
    void Promise.allSettled([stop()]);
  }
  signal?.addEventListener('abort', quit, { once: true });
  if (signal?.aborted === true) {
    quit();
  }
  return { result, stop, [Symbol.asyncIterator]: play };
}

import type { Listener, Model, Speaker } from '@lyen/core';
import type { Live } from '#src/live';
import { answer } from '#src/voiced/answer';
import { createEar } from '#src/voiced/ear';
import type { Detect } from '#src/voiced/ear';
import { createLevel } from '#src/voiced/level';

const cfg = { rate: 24_000, pause: 600, threshold: 0.01 } as const;

/** Settings for {@link voiced}. */
export type VoicedOptions = {
  /** What writes the answers. Any model of an agent works. */
  readonly model: Model;
  /** What writes down what the person says. One that takes sound while they talk is faster. */
  readonly listener: Listener;
  /** What says the answers. It must give raw sound: `speaker(model, { format: "pcm" })`. */
  readonly speaker: Speaker;
  /** How many samples a second of the microphone has. 24,000 by default. */
  readonly rate?: number;
  /**
   * Milliseconds of silence after which a person is done. 600 by default. With less, answers come
   * sooner, but people who think in the middle of a sentence are answered too early.
   */
  readonly pause?: number;
  /**
   * How loud speech is at least, from 0 to 1. 0.01 by default. It must also be three times as loud
   * as the noise in the room, which is measured all the time.
   */
  readonly threshold?: number;
  /**
   * Decides whether somebody talks, instead of the loudness. It gets 32 milliseconds of samples at a
   * time, in order. Use a model such as Silero here if there are other voices or sudden noises.
   */
  readonly detect?: Detect;
};

/**
 * Lets any text model hold a live call, with a model that listens and one that speaks around it.
 * It hears when somebody talks, has it written down, and says the answer sentence by sentence while
 * it is still being written. Each call needs its own `detect`, if that remembers anything.
 *
 * If the listener or the detector fails, the call ends, because nobody would be heard any more. If
 * the model or the speaker fails, only that run does.
 *
 * @param opts - The three models, and when a person is done.
 * @returns What {@link createCall} takes as `live`.
 *
 * @example
 * ```ts
 * const live = voiced({
 *   model: router(google)("gemini-3.8-flash"),
 *   listener: listener(deepgram.transcription("nova-3")),
 *   speaker: speaker(elevenlabs.speech("eleven_flash_v2_5"), { format: "pcm" }),
 * });
 * ```
 */
export function voiced(opts: VoicedOptions): Live {
  const { model, listener, speaker, rate = cfg.rate, pause = cfg.pause } = opts;
  const live: Live = {
    id: model.id,
    open: async ({ signal, on }) => {
      signal.throwIfAborted();
      const halt = new AbortController();
      const detect = opts.detect ?? createLevel(opts.threshold ?? cfg.threshold);
      const both = AbortSignal.any([signal, halt.signal]);
      return {
        send: createEar({ listener, detect, rate, pause, signal: both, on }),
        answer: (req) => answer(req, { model, speaker }),
        close: (): void => {
          halt.abort();
        },
      };
    },
  };
  return live;
}

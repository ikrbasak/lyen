import type {
  SharedV4ProviderOptions,
  SpeechModelV4,
  Experimental_StreamingSpeechModelV4 as StreamingSpeechModelV4,
} from '@ai-sdk/provider';
import type { Sound, Speaker } from '@lyen/core';
import { calmly, failure, quiet, unable } from '#src/failure';
import { bytesof } from '#src/sound';
import type { Format } from '#src/sound';

type Name = 'mp3' | 'wav' | 'opus' | 'aac' | 'flac' | 'pcm';

const formats: Readonly<Record<Name, Format>> = {
  mp3: { type: 'audio/mpeg' },
  wav: { type: 'audio/wav' },
  opus: { type: 'audio/ogg' },
  aac: { type: 'audio/aac' },
  flac: { type: 'audio/flac' },
  pcm: { type: 'audio/pcm', rate: 24_000 },
};

/** Settings for {@link speaker}. A provider ignores those that it does not know. */
export type SpeakerOptions = {
  /** Who speaks, in the words of the provider. */
  readonly voice?: string;
  /** The format of the sound. `mp3` by default. */
  readonly format?: Name;
  /** How to speak, such as `Slow and friendly`. */
  readonly instructions?: string;
  /** 1 is the usual speed. */
  readonly speed?: number;
  /** The language, as a code of two letters. */
  readonly language?: string;
  /** Options for one provider, by its name. */
  readonly extra?: SharedV4ProviderOptions;
};

function streams(model: SpeechModelV4): model is StreamingSpeechModelV4 {
  return 'doStream' in model && typeof model.doStream === 'function';
}

function mediaof({ type, rate }: Format): string {
  return rate === undefined ? type : `${type};rate=${rate}`;
}

type Ask = { readonly text: string; readonly format: Format; readonly signal: AbortSignal };

// The sound while it is made.
async function* flow(
  model: StreamingSpeechModelV4,
  { text, format, signal }: Ask,
  more: Omit<SpeakerOptions, 'format' | 'extra'>,
): AsyncGenerator<Sound> {
  const { stream } = await model.doStream({
    text: ReadableStream.from([{ type: 'text', text } as const]),
    outputFormat: format,
    abortSignal: signal,
    ...more,
  });
  let done = false;
  for await (const part of stream) {
    if (part.type === 'audio' && part.audio.length > 0) {
      yield { data: bytesof(part.audio), media: mediaof(part.audioFormat) };
    } else if (part.type === 'error') {
      throw failure(part.error);
    }
    done ||= part.type === 'finish';
  }
  if (!done) {
    throw new Error(`${model.provider}/${model.modelId} broke off before the end of the sound`);
  }
}

/**
 * Turns a speech model of the AI SDK into one for Lyen. The sound comes in pieces if the provider
 * can stream, and as a whole otherwise.
 *
 * @param model - From an AI SDK provider.
 * @param opts - Settings for every call.
 * @returns A model that speaks.
 *
 * @example
 * ```ts
 * const voice = speaker(elevenlabs.speech("eleven_flash_v2_5"), { voice: "21m00Tcm4TlvDq8ikWAM" });
 * for await (const { data } of voice.speak("Hello", signal)) file.write(data);
 * ```
 */
export function speaker(model: SpeechModelV4, opts: SpeakerOptions = {}): Speaker {
  const { format = 'mp3', extra, ...rest } = opts;
  const more = { ...rest, ...(extra && { providerOptions: extra }) };
  const res: Speaker = {
    id: `${model.provider}/${model.modelId}`,
    async *speak(text, signal) {
      if (streams(model)) {
        try {
          yield* flow(model, { text, format: formats[format], signal }, more);
          return;
        } catch (error) {
          if (!unable(error)) {
            throw quiet(error);
          }
        }
      }
      const { audio } = await calmly(async () =>
        model.doGenerate({
          text,
          outputFormat: format,
          abortSignal: signal,
          ...more,
        }),
      );
      yield { data: bytesof(audio), media: mediaof(formats[format]) };
    },
  };
  return res;
}

import type { SharedV4ProviderOptions, TranscriptionModelV4 } from '@ai-sdk/provider';
import type { Listener, Recording } from '@lyen/core';
import { calmly, failure, quiet, unable } from '#src/failure';
import { formatof, gather, wav } from '#src/sound';
import type { Format } from '#src/sound';

/** Settings for {@link listener}. */
export type ListenerOptions = {
  /** Options for one provider, by its name, such as the language. */
  readonly extra?: SharedV4ProviderOptions;
};

type Pieces = AsyncIterable<Uint8Array>;

type Source = {
  readonly stream: ReadableStream<Uint8Array>;
  /** Whether a provider has begun to read. What it has read is gone. */
  readonly begun: () => boolean;
};

// Reads only when asked, so that a provider that cannot stream leaves everything to the next try.
function source(pieces: Pieces): Source {
  const state = { begun: false };
  const all = pieces[Symbol.asyncIterator]();
  const stream = new ReadableStream<Uint8Array>(
    {
      pull: async (to): Promise<void> => {
        state.begun = true;
        const next = await all.next();
        if (next.done === true) {
          to.close();
        } else {
          to.enqueue(next.value);
        }
      },
      cancel: async (): Promise<void> => {
        await (state.begun && all.return?.());
      },
    },
    { highWaterMark: 0 },
  );
  return { stream, begun: () => state.begun };
}

/**
 * Turns a transcription model of the AI SDK into one for Lyen. Raw sound that comes in pieces is
 * sent on while the person still talks, if the model can take it that way. In all other cases the
 * whole recording is sent once it has ended, up to 25 MB.
 *
 * @param model - From an AI SDK provider.
 * @param opts - Settings for every call.
 * @returns A model that listens.
 *
 * @example
 * ```ts
 * const ear = listener(openai.transcription("gpt-transcribe"));
 * const text = await ear.listen({ data, media: "audio/webm" }, signal);
 * ```
 */
export function listener(model: TranscriptionModelV4, opts: ListenerOptions = {}): Listener {
  const more = opts.extra && { providerOptions: opts.extra };
  const id = `${model.provider}/${model.modelId}`;

  async function whole(
    data: Uint8Array,
    { type, rate }: Format,
    signal: AbortSignal,
  ): Promise<string> {
    const raw = rate !== undefined;
    const { text } = await calmly(async () =>
      model.doGenerate({
        audio: raw ? wav(data, rate) : data,
        mediaType: raw ? 'audio/wav' : type,
        abortSignal: signal,
        ...more,
      }),
    );
    return text.trim();
  }

  // Returns nothing if the model cannot do this, and has not read anything.
  async function flow(
    { stream: audio, begun }: Source,
    format: Format,
    signal: AbortSignal,
  ): Promise<string | undefined> {
    try {
      const res = await model.doStream?.({
        audio,
        inputAudioFormat: format,
        abortSignal: signal,
        ...more,
      });
      for await (const part of res?.stream ?? []) {
        if (part.type === 'error') {
          throw failure(part.error);
        }
        if (part.type === 'finish') {
          return part.text.trim();
        }
      }
    } catch (error) {
      if (unable(error) && !begun()) {
        return undefined;
      }
      throw quiet(error);
    }
    throw new Error(`${id} broke off before the end of the text`);
  }

  const res: Listener = {
    id,
    listen: async ({ data, media }: Recording, signal) => {
      const format = formatof(media);
      if (data instanceof Uint8Array) {
        return whole(data, format, signal);
      }
      if (!model.doStream || format.rate === undefined) {
        return whole(await gather(data, signal), format, signal);
      }
      const from = source(data);
      const text = await flow(from, format, signal);
      return text ?? whole(await gather(from.stream, signal), format, signal);
    },
  };
  return res;
}

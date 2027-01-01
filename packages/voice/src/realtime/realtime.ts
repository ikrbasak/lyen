import type { Live, LiveEvent, LiveSession } from '#src/live';
import { aborted } from '#src/queue';
import { talk } from '#src/realtime/session';
import type { Talk } from '#src/realtime/session';
import { dial } from '#src/realtime/socket';
import type { Line } from '#src/realtime/socket';
import { inside, trouble } from '#src/realtime/wire';
import type { Json } from '#src/realtime/wire';

const cfg = {
  url: 'wss://api.openai.com/v1/realtime',
  ear: 'gpt-transcribe',
  format: { type: 'audio/pcm', rate: 24_000 },
  wait: 15_000,
} as const;

/** Settings for {@link realtime}. */
export type RealtimeOptions = {
  /** A key of the API. Keep it on your server. */
  readonly key: string;
  /** The model, such as `gpt-realtime-2.1`. */
  readonly model: string;
  /** The voice, such as `marin`. */
  readonly voice?: string;
  /**
   * What writes down what people say. `gpt-transcribe` by default. It must work with voice activity
   * detection, which `gpt-live-transcribe` does not.
   */
  readonly ear?: string;
  /** The languages that people may speak, such as `['en', 'de']`. */
  readonly languages?: readonly string[];
  /** Milliseconds of silence after which a person is done. The server decides by default. */
  readonly pause?: number;
  /** How loud speech must be, from 0 to 1. Raise it in noisy places. The server decides by default. */
  readonly threshold?: number;
  /**
   * Names the person for the safety checks of OpenAI, so that abuse by one is not held against all.
   * At most 128 characters, and no name or email address: use a hash of your own id.
   */
  readonly person?: string;
  /** Another address, for a proxy of yours. */
  readonly url?: string;
};

function settings(opts: RealtimeOptions): Json {
  const { voice, ear = cfg.ear, languages, pause, threshold } = opts;
  return {
    type: 'realtime',
    output_modalities: ['audio'],
    audio: {
      input: {
        format: cfg.format,
        transcription: { model: ear, ...(languages && { languages }) },
        // The server only says when a turn is over. What happens then is for the agent to decide.
        turn_detection: {
          type: 'server_vad',
          create_response: false,
          interrupt_response: false,
          ...(pause !== undefined && { silence_duration_ms: pause }),
          ...(threshold !== undefined && { threshold }),
        },
      },
      output: { format: cfg.format, ...(voice !== undefined && { voice }) },
    },
  };
}

type Opening = { readonly ready: Promise<LiveSession>; readonly close: () => void };

function connect(opts: RealtimeOptions, on: (event: LiveEvent) => void): Opening {
  const { key, model, person, url = cfg.url } = opts;
  const ready = Promise.withResolvers<LiveSession>();
  const now: { talk?: Talk } = {};
  const address = new URL(url);
  address.searchParams.set('model', model);

  function begin(event: Json, line: Line): void {
    if (event.type === 'session.created') {
      line.send({ type: 'session.update', session: settings(opts) });
    } else if (event.type === 'session.updated') {
      now.talk = talk(line, on);
      ready.resolve(now.talk.session);
    } else if (event.type === 'error') {
      ready.reject(trouble(inside(event, 'error')));
    }
  }
  const line = dial(
    address.href,
    {
      authorization: `Bearer ${key}`,
      ...(person !== undefined && { 'openai-safety-identifier': person }),
    },
    {
      on: (event, self) => {
        (now.talk?.take ?? begin)(event, self);
      },
      lost: (error) => {
        ready.reject(error);
        now.talk?.lose(error);
        on({ type: 'closed', error });
      },
    },
  );
  return { ready: ready.promise, close: line.close };
}

/**
 * Connects to a model of the Realtime API of OpenAI. Sound goes in and comes out as
 * `audio/pcm;rate=24000`: samples of 16 bits, little-endian, in one channel.
 *
 * @param opts - The key, the model and its voice.
 * @returns What {@link createCall} takes as `live`.
 *
 * @example
 * ```ts
 * const live = realtime({ key: cfg.openai.key, model: "gpt-realtime-2.1", voice: "marin" });
 * ```
 */
export function realtime(opts: RealtimeOptions): Live {
  const live: Live = {
    id: opts.model,
    open: async ({ signal, on }) => {
      const over = aborted(AbortSignal.any([signal, AbortSignal.timeout(cfg.wait)]));
      const { ready, close } = connect(opts, on);
      try {
        return await Promise.race([ready, over]);
      } catch (error) {
        close();
        throw error;
      }
    },
  };
  return live;
}

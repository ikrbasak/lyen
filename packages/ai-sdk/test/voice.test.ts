import type {
  Experimental_SpeechModelV4StreamPart as SpeechPart,
  Experimental_StreamingSpeechModelV4 as StreamingSpeechModelV4,
  TranscriptionModelV4,
  TranscriptionModelV4StreamPart,
} from '@ai-sdk/provider';
import { describe, expect, test, vi } from 'vitest';
import { listener, speaker } from '#src/index';

const { signal } = new AbortController();
const response = { timestamp: new Date(0), modelId: 'tiny' };
const about = { specificationVersion: 'v4', provider: 'fake', modelId: 'tiny' } as const;
const pcm = { type: 'audio/pcm', rate: 16_000 };

type Stream = StreamingSpeechModelV4['doStream'];

function mouth(doStream: Stream): StreamingSpeechModelV4 {
  return {
    ...about,
    doGenerate: async ({ text }) => ({ audio: btoa(text), warnings: [], response }),
    doStream,
  };
}

function spoken(...parts: readonly SpeechPart[]): Stream {
  return async () => ({ stream: ReadableStream.from(parts) });
}

function unable(): never {
  throw Object.assign(new Error('No'), { name: 'AI_UnsupportedFunctionalityError' });
}

async function say(model: StreamingSpeechModelV4): Promise<readonly string[]> {
  const all: string[] = [];
  for await (const { data, media } of speaker(model).speak('Hi', signal)) {
    all.push(`${Buffer.from(data).toString()} ${media}`);
  }
  return all;
}

function ear(
  parts: readonly TranscriptionModelV4StreamPart[],
  doGenerate = vi.fn<TranscriptionModelV4['doGenerate']>(),
): TranscriptionModelV4 {
  return {
    ...about,
    doGenerate,
    doStream: async () => ({ stream: ReadableStream.from(parts) }),
  };
}

async function* endless(size: number): AsyncGenerator<Uint8Array> {
  for (;;) {
    yield new Uint8Array(size);
  }
}

describe('models for sound', () => {
  test('sound comes in pieces if the provider can stream', async () => {
    const model = mouth(
      spoken(
        { type: 'audio', audio: btoa('ab'), audioFormat: pcm },
        { type: 'audio', audio: new Uint8Array(), audioFormat: pcm },
        { type: 'audio', audio: Buffer.from('cd'), audioFormat: { type: 'audio/mpeg' } },
        { type: 'finish' },
      ),
    );

    await expect(say(model)).resolves.toStrictEqual(['ab audio/pcm;rate=16000', 'cd audio/mpeg']);
  });

  test('sound comes as a whole if this model cannot stream', async () => {
    await expect(say(mouth(async () => unable()))).resolves.toStrictEqual(['Hi audio/mpeg']);
  });

  test('half a sound is an error', async () => {
    const audio = { type: 'audio', audio: btoa('ab'), audioFormat: pcm } as const;
    const error = { type: 'error', error: { message: 'Too busy' } } as const;

    await expect(say(mouth(spoken(audio)))).rejects.toThrow('fake/tiny broke off');
    await expect(say(mouth(spoken(audio, error)))).rejects.toThrow('Too busy');
  });

  test('half a text is an error', async () => {
    const recording = { data: endless(2), media: 'audio/pcm' };
    const delta = { type: 'transcript-delta', delta: 'Hi' } as const;
    const error = { type: 'error', error: { message: 'Too busy' } } as const;

    await expect(listener(ear([delta])).listen(recording, signal)).rejects.toThrow('broke off');
    await expect(listener(ear([delta, error])).listen(recording, signal)).rejects.toThrow(
      'Too busy',
    );
  });

  test('a recording that never ends is given up, and nothing is sent', async () => {
    const ask = vi.fn<TranscriptionModelV4['doGenerate']>();
    const recording = { data: endless(1_000_000), media: 'audio/mpeg' };

    await expect(listener(ear([], ask)).listen(recording, signal)).rejects.toThrow('longer than');
    expect(ask).not.toHaveBeenCalled();
  });
});

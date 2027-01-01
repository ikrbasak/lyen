import type { Listener, Speaker } from '@lyen/core';
import { connectVoice, serveVoice } from '@lyen/providers';
import type { VoiceScript, VoiceServer } from '@lyen/providers';
import { describe, expect, onTestFinished, test } from 'vitest';
import { listener, speaker } from '#src/index';

const { signal } = new AbortController();
const pcm = 'audio/pcm;rate=24000';

type Mouth = { readonly server: VoiceServer; readonly voice: Speaker; readonly ear: Listener };

async function openai(script: VoiceScript = {}, model = 'gpt-transcribe'): Promise<Mouth> {
  const server = await serveVoice(script);
  onTestFinished(server.close);
  const { speech, transcription } = await connectVoice(server.url);
  const voice = speaker(speech('gpt-4o-mini-tts'), { voice: 'coral', speed: 1.5, format: 'wav' });
  return { server, voice, ear: listener(transcription(model)) };
}

async function* pieces(...all: readonly string[]): AsyncGenerator<Uint8Array> {
  for (const piece of all) {
    yield Buffer.from(piece);
  }
}

async function say(voice: Speaker, text: string): Promise<readonly [string, string][]> {
  const all: [string, string][] = [];
  for await (const { data, media } of voice.speak(text, signal)) {
    all.push([Buffer.from(data).toString(), media]);
  }
  return all;
}

describe('sound with the real package of OpenAI', () => {
  test('a text becomes sound', async () => {
    const { server, voice } = await openai();

    await expect(say(voice, 'Hello.')).resolves.toStrictEqual([['sound of Hello.', 'audio/wav']]);
    expect(server.requests).toStrictEqual([
      {
        path: '/v1/audio/speech',
        fields: {
          model: 'gpt-4o-mini-tts',
          input: 'Hello.',
          voice: 'coral',
          response_format: 'wav',
          speed: 1.5,
        },
      },
    ]);
  });

  test('a recording of a browser becomes text', async () => {
    const { server, ear } = await openai({ hears: [' Hi there. '] });
    const data = Buffer.from('webm');

    await expect(ear.listen({ data, media: 'audio/webm;codecs=opus' }, signal)).resolves.toBe(
      'Hi there.',
    );
    expect(server.requests).toMatchObject([
      { fields: { model: 'gpt-transcribe' }, file: { file: 'audio.webm', data } },
    ]);
  });

  test('raw sound is sent as a file that says what is in it', async () => {
    const { server, ear } = await openai({ hears: ['Hi'] });

    await expect(ear.listen({ data: Buffer.alloc(480), media: pcm }, signal)).resolves.toBe('Hi');

    const data = server.requests[0]?.file?.data;

    expect(data?.toString('latin1', 0, 16)).toBe('RIFF\u0004\u0002\u0000\u0000WAVEfmt ');
    expect([data?.readUInt32LE(24), data?.readUInt32LE(40)]).toStrictEqual([24_000, 480]);
  });

  test('raw sound is sent on while the person still talks', async () => {
    const { server, ear } = await openai({ hears: ['Hi there'] });
    const data = pieces('abcd', 'efgh');

    await expect(ear.listen({ data, media: pcm }, signal)).resolves.toBe('Hi there');
    expect(server.sessions[0]?.sent.map(({ type }) => type)).toStrictEqual([
      'session.update',
      'input_audio_buffer.append',
      'input_audio_buffer.append',
      'input_audio_buffer.commit',
    ]);
    expect([server.requests, server.refused()]).toStrictEqual([[], []]);
  });

  test('a model that cannot do that gets the whole recording', async () => {
    const { server, ear } = await openai({ hears: ['Hi'] }, 'gpt-4o-transcribe-diarize');

    await expect(ear.listen({ data: pieces('ab', 'cd'), media: pcm }, signal)).resolves.toBe('Hi');
    expect(server.requests[0]?.file?.data.toString('latin1', 44)).toBe('abcd');
    expect(server.sessions).toHaveLength(0);
  });

  test('a connection that breaks is not a silent person', async () => {
    const { server, ear } = await openai({ hears: ['Hi'] });
    async function* broken(): AsyncGenerator<Uint8Array> {
      yield Buffer.from('abcd');
      await server.sessions[0]?.until('input_audio_buffer.append');
      server.drop();
      yield Buffer.from('abcd');
    }

    await expect(ear.listen({ data: broken(), media: pcm }, signal)).rejects.toThrow(
      /broke off|error/u,
    );
  });

  test('errors of the provider come through', async () => {
    const { voice, ear } = await openai({ fail: 'key' });

    await expect(say(voice, 'Hi')).rejects.toThrow('Incorrect API key');
    await expect(
      ear.listen({ data: Buffer.from('mp3'), media: 'audio/mpeg' }, signal),
    ).rejects.toThrow('Incorrect API key');
  });

  test('an abort ends the request', async () => {
    const { ear } = await openai({ hears: ['Hi'] });
    const recording = { data: pieces('abcd'), media: pcm };

    await expect(ear.listen(recording, AbortSignal.abort(new Error('Gone')))).rejects.toThrow(
      'Gone',
    );
  });
});

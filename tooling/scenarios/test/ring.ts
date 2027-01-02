import { adapt, listener, speaker } from '@lyen/ai-sdk';
import { createKit, createMemory, createStore } from '@lyen/core';
import type { Model } from '@lyen/core';
import { connect, connectVoice, serve, serveVoice } from '@lyen/providers';
import type { Answer, Api, Server, VoiceServer } from '@lyen/providers';
import { createCall, voiced } from '@lyen/voice';
import type { CallPart } from '@lyen/voice';
import { pino } from 'pino';
import { onTestFinished } from 'vitest';
import { z } from 'zod';

const log = pino({ enabled: false });
const second = 24_000;

export type Ring = {
  /** Resolves with what was heard, once it is so many parts. */
  readonly heard: (count: number) => Promise<readonly CallPart[]>;
  /** What writes the answers. */
  readonly texts: Server;
  /** What listens and speaks. */
  readonly sounds: VoiceServer;
};

// Half a second of a tone, and the silence after it.
function saying(): Buffer {
  const loud = Int16Array.from({ length: second / 2 }, (_sample, at) => 9000 * Math.sin(at / 9));
  return Buffer.concat([Buffer.from(loud.buffer), Buffer.alloc(second * 2)]);
}

const { agent, start, tool } = createKit<{ readonly voice: Model }>();

const orders = tool({
  id: 'orders',
  name: 'Orders',
  description: 'Finds an order',
  input: z.object({ id: z.string() }),
  needs: [],
  run: async ({ input }) => `${input.id} was sent`,
});

// Calls an agent with a model of a provider, and says one thing.
export async function ring(api: Api, answers: readonly Answer[], text: string): Promise<Ring> {
  const texts = await serve(api, answers);
  onTestFinished(texts.close);
  const sounds = await serveVoice({ hears: [text] });
  onTestFinished(sounds.close);
  const voices = await connectVoice(sounds.url);
  const memory = createMemory({ store: createStore() });
  const chat = agent({
    id: 'chat',
    name: 'Chat',
    description: 'Answers',
    instructions: 'Be kind.',
    needs: ['voice'],
    model: ({ deps }) => deps.voice,
    memory,
    tools: { orders },
  });
  const app = start({ agents: { chat }, context: ['voice'], deps: {}, log });
  const call = await createCall({
    live: voiced({
      model: adapt(await connect(api, texts.url)),
      listener: listener(voices.transcription('gpt-transcribe')),
      speaker: speaker(voices.speech('gpt-speech'), { voice: 'marin', format: 'pcm' }),
    }),
    thread: { memory, id: 't' },
    reply: ({ text: prompt, voice, signal }) =>
      app.stream('chat', { prompt, thread: 't' }, { signal, context: { voice } }),
  });
  onTestFinished(call.close);
  async function heard(count: number): Promise<readonly CallPart[]> {
    const parts: CallPart[] = [];
    for await (const part of call) {
      parts.push(part);
      if (parts.length === count) {
        break;
      }
    }
    return parts;
  }
  call.send(saying());
  return { heard, texts, sounds };
}

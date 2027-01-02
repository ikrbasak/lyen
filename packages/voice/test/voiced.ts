import { setTimeout as sleep } from 'node:timers/promises';
import { createKit, createMemory, createStore } from '@lyen/core';
import type { Agent, App, Guard, Listener, Model, Sound, Speaker, StoredMemory } from '@lyen/core';
import { onTestFinished } from 'vitest';
import { createCall, voiced } from '#src/index';
import type { Call, CallPart, VoicedOptions } from '#src/index';
import { log, pay } from '#test/setup';
import type { Deps as Pay } from '#test/setup';

const rate = 24_000;

// A tone, or noise of any loudness, for so many milliseconds.
export function tone(ms: number, loud = 0.2): Buffer {
  const count = (ms * rate) / 1000;
  const samples = Int16Array.from(
    { length: count },
    (_sample, at) => Math.sin(at / 9) * loud * 32_767 * Math.SQRT2,
  );
  return Buffer.from(samples.buffer);
}

export type Ear = { readonly sizes: readonly number[] } & Listener;

// Understands each recording as the next text, once all of it is there.
export function ear(...texts: readonly (string | Error)[]): Ear {
  const sizes: number[] = [];
  const now = { count: 0 };
  return {
    id: 'ear',
    sizes,
    listen: async ({ data }): Promise<string> => {
      const at = now.count;
      now.count += 1;
      let size = 0;
      for await (const piece of data instanceof Uint8Array ? [data] : data) {
        size += piece.length;
      }
      sizes[at] = size / (rate / 500);
      const text = texts[at] ?? '';
      if (text instanceof Error) {
        throw text;
      }
      return text;
    },
  };
}

// Says each letter in 10 milliseconds, in pieces that end in the middle of a sample.
export function voice(
  each: (text: string, signal: AbortSignal) => unknown = () => '',
): { readonly asked: readonly string[] } & Speaker {
  const asked: string[] = [];
  return {
    id: 'voice',
    asked,
    async *speak(text, signal): AsyncGenerator<Sound> {
      asked.push(text);
      await each(text, signal);
      const data = tone(text.length * 10);
      yield { data: data.subarray(0, 101), media: `audio/pcm;rate=${rate}` };
      yield { data: data.subarray(101), media: `audio/pcm;rate=${rate}` };
    },
  };
}

type Deps = Pay & { readonly voice: Model };

export type Line = {
  readonly app: App<{ readonly chat: Agent<Deps, 'pay' | 'voice', string> }, Pick<Deps, 'voice'>>;
  readonly memory: StoredMemory;
  readonly call: Call;
  readonly parts: readonly CallPart[];
  readonly over: Promise<void>;
  /** The person says one thing. */
  readonly say: () => void;
  readonly heard: () => string;
  readonly kinds: () => readonly string[];
};

const { agent, start, tool } = createKit<Deps>();

// Calls an agent whose model is made of these parts.
export async function ring(
  parts: VoicedOptions,
  guards: readonly Guard<object, never>[] = [],
): Promise<Line> {
  const store = createStore();
  const memory = createMemory({ store });
  const chat = agent({
    id: 'chat',
    name: 'Chat',
    description: 'Answers',
    instructions: 'Be kind.',
    needs: ['voice'],
    model: ({ deps }) => deps.voice,
    memory,
    guards,
    tools: { pay: tool(pay) },
  });
  const app = start({
    agents: { chat },
    context: ['voice'],
    deps: { pay: async (): Promise<string> => 'paid' },
    store,
    log,
  });
  const call = await createCall({
    live: voiced(parts),
    thread: { memory, id: 't' },
    reply: ({ text, voice: model, signal }) =>
      app.stream('chat', { prompt: text, thread: 't' }, { signal, context: { voice: model } }),
  });
  onTestFinished(call.close);
  const got: CallPart[] = [];
  async function listen(): Promise<void> {
    for await (const part of call) {
      got.push(part);
    }
  }
  const over = listen();
  void Promise.allSettled([over]);
  return {
    app,
    memory,
    call,
    parts: got,
    over,
    say: (): void => {
      call.send(tone(300));
      call.send(tone(800, 0));
    },
    heard: () => got.map((part) => (part.type === 'sound' ? part.text : '')).join(''),
    kinds: () => got.map(({ type }) => type),
  };
}

export async function soon(): Promise<void> {
  await sleep(50);
}

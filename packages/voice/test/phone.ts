import { createKit, createMemory, createStore } from '@lyen/core';
import type { Agent, App, Guard, Model, Schema, Store, StoredMemory, Tool } from '@lyen/core';
import { serveVoice } from '@lyen/providers';
import type { Item, VoiceScript, VoiceServer } from '@lyen/providers';
import { onTestFinished } from 'vitest';
import { z } from 'zod';
import { createCall, realtime } from '#src/index';
import type { Call, CallPart } from '#src/index';
import { log } from '#test/setup';

export type Deps = {
  readonly pay: (amount: number, signal: AbortSignal) => Promise<string>;
  readonly voice: Model;
};
type Money = { readonly amount: number };
type Pay = Tool<Deps, 'pay', Schema<Money>, string>;

const { agent, start, tool } = createKit<Deps>();
const money: Schema<Money> = z.object({ amount: z.number() });

const pay: Pay = tool({
  id: 'pay',
  name: 'Pay',
  description: 'Pays',
  input: money,
  needs: ['pay'],
  // Asks a person for more than ten.
  approve: ({ input }) => input.amount > 10,
  run: async ({ input, deps, signal }) => deps.pay(input.amount, signal),
});

export type Chat = App<
  { readonly chat: Agent<Deps, 'pay' | 'voice', string> },
  Pick<Deps, 'voice'>
>;

/** A call with an agent, and both ends of the line. */
export type Phone = {
  readonly app: Chat;
  readonly memory: StoredMemory;
  readonly server: VoiceServer;
  readonly call: Call;
  /** What the call has given so far. */
  readonly parts: readonly CallPart[];
  /** Resolves when the loop over the call ends. */
  readonly over: Promise<void>;
  /** The person talks. */
  readonly talk: () => void;
  /** The person is silent. */
  readonly rest: () => void;
  /** The person says one thing. */
  readonly say: () => void;
  /** What was played, in words. */
  readonly heard: () => string;
  /** What the model knows, as `kind: text`. */
  readonly known: () => readonly string[];
};

export type PhoneOptions = {
  readonly guards?: readonly Guard<object, never>[];
  readonly store?: Store;
  readonly steps?: number;
} & VoiceScript &
  Partial<Pick<Deps, 'pay'>>;

const size = 4800;

function line({ kind, text }: Item): string {
  return `${kind}: ${text}`;
}

export function boot({ guards = [], store = createStore(), steps = 5, ...deps }: PhoneOptions): {
  readonly app: Chat;
  readonly memory: StoredMemory;
} {
  const memory = createMemory({ store });
  const chat = agent({
    id: 'chat',
    name: 'Chat',
    description: 'Answers',
    instructions: 'Be kind.',
    needs: ['voice'],
    model: ({ deps: { voice } }) => voice,
    limit: { steps },
    memory,
    guards,
    tools: { pay },
  });
  const { pay: work = async (): Promise<string> => 'paid' } = deps;
  const app = start({ agents: { chat }, context: ['voice'], deps: { pay: work }, store, log });
  return { app, memory };
}

// Calls the agent, and plays all that comes at once, as a program for a browser would.
export async function dial(opts: PhoneOptions = {}): Promise<Phone> {
  const { app, memory } = boot(opts);
  const server = await serveVoice(opts);
  onTestFinished(server.close);
  const call = await createCall({
    live: realtime({
      key: 'test',
      model: 'gpt-realtime-2.1',
      voice: 'marin',
      url: `${server.url.replace('http', 'ws')}/v1/realtime`,
    }),
    thread: { memory, id: 't' },
    reply: ({ text, voice, signal }) =>
      app.stream('chat', { prompt: text, thread: 't' }, { signal, context: { voice } }),
  });
  onTestFinished(call.close);
  const parts: CallPart[] = [];
  async function listen(): Promise<void> {
    for await (const part of call) {
      parts.push(part);
    }
  }
  const over = listen();
  void Promise.allSettled([over]);
  function talk(): void {
    call.send(Buffer.alloc(size, 1));
  }
  function rest(): void {
    call.send(Buffer.alloc(size));
  }
  return {
    app,
    memory,
    server,
    call,
    parts,
    over,
    talk,
    rest,
    say: (): void => {
      talk();
      rest();
    },
    heard: () => parts.map((part) => (part.type === 'sound' ? part.text : '')).join(''),
    known: () => (server.sessions.at(-1)?.items ?? []).map((item) => line(item)),
  };
}

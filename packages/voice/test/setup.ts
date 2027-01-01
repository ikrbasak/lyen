import { createKit, createMemory, createStore } from '@lyen/core';
import type {
  Agent,
  App,
  Guard,
  Logger,
  Model,
  ModelPart,
  ModelRequest,
  Schema,
  Sound,
  Speaker,
  StoredMemory,
  Tool,
} from '@lyen/core';
import { pino } from 'pino';
import { z } from 'zod';

export const log: Logger = pino({ enabled: false });

export type Deps = { readonly pay: (amount: number, signal: AbortSignal) => Promise<string> };
type Money = { readonly amount: number };

const { agent, start, tool } = createKit<Deps>();
const money: Schema<Money> = z.object({ amount: z.number() });

// Asks a person for more than ten.
export const pay: Tool<Deps, 'pay', Schema<Money>, string> = tool({
  id: 'pay',
  name: 'Pay',
  description: 'Pays',
  input: money,
  needs: ['pay'],
  approve: ({ input }) => input.amount > 10,
  run: async ({ input, deps, signal }) => deps.pay(input.amount, signal),
});

export async function forever(signal: AbortSignal): Promise<never> {
  const over = Promise.withResolvers<never>();
  signal.addEventListener('abort', () => {
    over.reject(signal.reason);
  });
  return over.promise;
}

type Say = string | ((signal: AbortSignal) => Promise<unknown>) | { readonly amount: number };

export type Script = { readonly requests: readonly ModelRequest[] } & Model;

// Writes each answer in words. `forever` in an answer waits until the run is stopped.
export function script(...answers: readonly (readonly Say[])[]): Script {
  const requests: ModelRequest[] = [];
  return {
    id: 'script',
    requests,
    async *stream(req): AsyncGenerator<ModelPart> {
      const answer = answers[requests.length] ?? [];
      requests.push(req);
      for (const [at, part] of answer.entries()) {
        if (typeof part === 'string') {
          for (const text of part.split(/(?<= )/u)) {
            yield { type: 'text', text };
          }
        } else if (typeof part === 'function') {
          await part(req.signal);
        } else {
          yield { type: 'call', id: `c${requests.length}${at}`, name: 'pay', input: part };
        }
      }
      yield { type: 'finish', reason: 'stop', usage: { input: 1, output: 1, cached: 0 } };
    },
  };
}

export type Mouth = {
  /** What it was asked to say, in order. */
  readonly asked: readonly string[];
  /** What it was told to stop. */
  readonly stopped: readonly string[];
} & Speaker;

// Says each text in two pieces.
export function mouth(each: (text: string, signal: AbortSignal) => unknown = () => ''): Mouth {
  const asked: string[] = [];
  const stopped: string[] = [];
  return {
    id: 'mouth',
    asked,
    stopped,
    async *speak(text, signal): AsyncGenerator<Sound> {
      asked.push(text);
      signal.addEventListener('abort', () => {
        stopped.push(text);
      });
      await each(text, signal);
      const half = Math.ceil(text.length / 2);
      for (const part of [text.slice(0, half), text.slice(half)]) {
        yield { data: Buffer.from(part), media: 'audio/mpeg' };
      }
    },
  };
}

// Waits when a text that begins like this is to be said, until it is stopped.
export function stuck(begin: string): Mouth {
  return mouth(async (text, signal): Promise<unknown> =>
    text.startsWith(begin) ? forever(signal) : '',
  );
}

export type Place = {
  readonly app: App<{ readonly chat: Agent<Deps, 'pay', string> }>;
  readonly memory: StoredMemory;
};

export function boot(
  model: Model,
  {
    guards = [],
    pay: work = async (): Promise<string> => 'paid',
  }: {
    readonly guards?: readonly Guard<object, never>[];
  } & Partial<Deps> = {},
): Place {
  const store = createStore();
  const memory = createMemory({ store });
  const chat = agent({
    id: 'chat',
    name: 'Chat',
    description: 'Answers',
    instructions: 'Be kind.',
    model,
    memory,
    guards,
    tools: { pay },
  });
  return { memory, app: start({ agents: { chat }, deps: { pay: work }, store, log }) };
}

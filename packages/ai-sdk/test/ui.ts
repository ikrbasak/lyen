import { z } from 'zod';
import { respond } from '#src/index';
import type { ChatOptions, Source } from '#src/index';

/** The part of a message of the AI SDK that the tests look at. */
export type Shown = {
  readonly id: string;
  readonly role: string;
  readonly parts: readonly unknown[];
};

type Fetch = (url: unknown, init: { readonly body: string }) => Promise<Response>;

type Transport = {
  readonly sendMessages: (opts: {
    readonly trigger: 'submit-message';
    readonly chatId: string;
    readonly messages: readonly Shown[];
  }) => Promise<ReadableStream<unknown>>;
};

type Kit = {
  readonly DefaultChatTransport: new (opts: { readonly fetch: Fetch }) => Transport;
  readonly readUIMessageStream: (opts: {
    readonly stream: ReadableStream<unknown>;
  }) => AsyncIterable<Shown>;
};

function iskit(value: unknown): value is Kit {
  return typeof value === 'object' && value !== null && 'DefaultChatTransport' in value;
}

// The type files of `ai` only compile with `skipLibCheck`, so it is loaded by a
// name that the compiler does not follow.
async function load(): Promise<Kit> {
  const name = ['ai'].join('');
  const kit: unknown = await import(name);
  if (!iskit(kit)) {
    throw new Error('This version of the AI SDK has no DefaultChatTransport');
  }
  return kit;
}

type Route = {
  readonly run: (messages: readonly unknown[]) => Source;
  readonly opts: ChatOptions | undefined;
};

const body = z.object({ messages: z.array(z.unknown()) });

// Sends a message with the transport of `useChat`, which checks each chunk, and
// returns the answer as it would show it.
export async function send(message: Shown, { run, opts }: Route): Promise<Shown | undefined> {
  const kit = await load();
  const transport = new kit.DefaultChatTransport({
    fetch: async (_url, init): Promise<Response> =>
      respond(run(body.parse(JSON.parse(init.body)).messages), opts),
  });
  const stream = await transport.sendMessages({
    trigger: 'submit-message',
    chatId: 'chat',
    messages: [message],
  });
  const seen = await Array.fromAsync(kit.readUIMessageStream({ stream }));
  return seen.at(-1);
}

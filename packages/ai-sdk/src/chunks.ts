import { StoppedError, SuspendedError } from '@lyen/core';
import type { Event, FileBlock, SourceBlock, Stream } from '@lyen/core';

/** One piece of a stream that `useChat` reads. */
export type Chunk =
  | { readonly type: 'start'; readonly messageId: string }
  | { readonly type: 'text-start' | 'reasoning-start'; readonly id: string }
  | { readonly type: 'text-delta' | 'reasoning-delta'; readonly id: string; readonly delta: string }
  | { readonly type: 'text-end' | 'reasoning-end'; readonly id: string }
  | {
      readonly type: 'tool-input-available';
      readonly toolCallId: string;
      readonly toolName: string;
      readonly input: unknown;
      readonly providerExecuted?: true;
    }
  | {
      readonly type: 'tool-output-available';
      readonly toolCallId: string;
      readonly output: unknown;
      readonly providerExecuted?: true;
    }
  | {
      readonly type: 'tool-output-error';
      readonly toolCallId: string;
      readonly errorText: string;
      readonly providerExecuted?: true;
    }
  | {
      readonly type: 'source-url';
      readonly sourceId: string;
      readonly url: string;
      readonly title?: string;
    }
  | {
      readonly type: 'source-document';
      readonly sourceId: string;
      readonly mediaType: string;
      readonly title: string;
      readonly filename?: string;
    }
  | {
      readonly type: 'file';
      readonly url: string;
      readonly mediaType: string;
      readonly filename?: string;
    }
  | {
      readonly type: 'data-progress';
      readonly data: { readonly path: readonly string[]; readonly data: unknown };
      readonly transient: true;
    }
  | {
      readonly type: 'data-question';
      readonly id: string;
      readonly data: { readonly run: string; readonly question: unknown };
    }
  | { readonly type: 'error'; readonly errorText: string }
  | { readonly type: 'abort' }
  | { readonly type: 'finish' };

/** How a run is shown to the user of a chat. */
export type ChatOptions = {
  /** Whether the browser gets the input and output of the agent's tools. True by default. */
  readonly tools?: boolean;
  /**
   * Turns an error into a text for the user. The error of a tool is a string.
   * By default they only learn that something went wrong, because errors can
   * hold secrets.
   */
  readonly error?: (error: unknown) => string;
};

/** A run, from `app.stream` or `app.follow`. */
export type Source = Pick<Stream<unknown>, 'id' | 'result'> & AsyncIterable<Event>;

type Words = Extract<Event, { readonly type: 'text' | 'reasoning' }>;

// `useChat` wants to know where each text begins and ends.
type Writer = {
  readonly add: (event: Words) => readonly Chunk[];
  readonly end: () => readonly Chunk[];
};

function writer(): Writer {
  const now = { type: 'text' as Words['type'], message: '', id: '', count: 0 };
  function end(): readonly Chunk[] {
    const { type, id } = now;
    now.id = '';
    return id === '' ? [] : [{ type: `${type}-end`, id }];
  }
  return {
    end,
    add: ({ type, message, text }): readonly Chunk[] => {
      const delta = { type: `${type}-delta`, delta: text } as const;
      if (now.id !== '' && now.type === type && now.message === message) {
        return [{ ...delta, id: now.id }];
      }
      const before = end();
      const id = String(now.count);
      Object.assign(now, { type, message, id, count: now.count + 1 });
      return [...before, { type: `${type}-start`, id }, { ...delta, id }];
    },
  };
}

type Settings = Required<ChatOptions>;

// The path of the run itself has one key, and that of its tools has two.
const depth = { run: 1, tool: 2 } as const;

function toolchunk(event: Event, { tools, error }: Settings): readonly Chunk[] {
  const { path } = event;
  if (!tools || path.length !== depth.tool) {
    return [];
  }
  const own = 'by' in event && event.by !== undefined && ({ providerExecuted: true } as const);
  if (event.type === 'start') {
    const { call: toolCallId, input } = event;
    const [, toolName = ''] = path;
    return [{ type: 'tool-input-available', toolCallId, toolName, input, ...own }];
  }
  if (event.type === 'end') {
    // `useChat` takes a tool without an output for one that still works.
    const { call: toolCallId, data: output = 'Done' } = event;
    return [{ type: 'tool-output-available', toolCallId, output, ...own }];
  }
  return event.type === 'fail'
    ? [{ type: 'tool-output-error', toolCallId: event.call, errorText: error(event.error), ...own }]
    : [];
}

function sourcechunk({ id: sourceId, url, title, media, name }: SourceBlock): Chunk {
  if (url !== undefined) {
    return { type: 'source-url', sourceId, url, ...(title !== undefined && { title }) };
  }
  return {
    type: 'source-document',
    sourceId,
    mediaType: media ?? 'application/octet-stream',
    title: title ?? name ?? sourceId,
    ...(name !== undefined && { filename: name }),
  };
}

function filechunk({ data, media: mediaType, name }: FileBlock): Chunk {
  // Base64 has no colon, and an address always has one.
  const url = data.includes(':') ? data : `data:${mediaType};base64,${data}`;
  return { type: 'file', url, mediaType, ...(name !== undefined && { filename: name }) };
}

// How the run ended, or why it waits.
function last(id: string, reason: unknown, { error }: Settings): Chunk {
  if (reason instanceof SuspendedError) {
    return { type: 'data-question', id, data: { run: reason.id, question: reason.question } };
  }
  const stopped = reason instanceof Error && reason.name === 'AbortError';
  return stopped || reason instanceof StoppedError
    ? { type: 'abort' }
    : { type: 'error', errorText: error(reason) };
}

async function* convert(stream: Source, opts: ChatOptions): AsyncGenerator<Chunk> {
  const { tools = true, error = (): string => 'Something went wrong' } = opts;
  const { add, end } = writer();
  yield { type: 'start', messageId: stream.id };
  for await (const event of stream) {
    const { type, path } = event;
    if (type === 'data') {
      yield { type: 'data-progress', data: { path, data: event.data }, transient: true };
    } else if (type === 'text' || type === 'reasoning') {
      yield* path.length === depth.run ? add(event) : [];
    } else if (type === 'source') {
      yield* path.length === depth.run ? [sourcechunk(event.source)] : [];
    } else if (type === 'file') {
      yield* path.length === depth.run ? [...end(), filechunk(event.file)] : [];
    } else {
      const more = toolchunk(event, { tools, error });
      // A tool that ran in the background can end in the middle of a text.
      yield* type === 'start' && more.length > 0 ? [...end(), ...more] : more;
    }
  }
  yield* end();
  const [res] = await Promise.allSettled([stream.result]);
  if (res.status === 'rejected') {
    yield last(stream.id, res.reason, { tools, error });
  }
  yield { type: 'finish' };
}

/**
 * Turns a run into the pieces that `useChat` of the AI SDK reads. Use it to
 * send them your own way, and {@link respond} otherwise.
 *
 * Shows the text, thoughts, sources and files of the agent and the tools it
 * calls, with those that the provider of the model runs, but not what
 * nested agents say. What a tool passes to `emit` arrives in `onData` as
 * `data-progress`. A run that pauses ends with a `data-question` part, which
 * has the id of the run and the question.
 *
 * @param stream - From `app.stream` or `app.follow`.
 * @param opts - What to show.
 * @returns The pieces, in order. Read them once.
 *
 * @example
 * ```ts
 * for await (const chunk of chunks(app.stream("chat", "Hi"))) socket.send(JSON.stringify(chunk));
 * ```
 */
export function chunks(stream: Source, opts: ChatOptions = {}): AsyncIterable<Chunk> {
  return convert(stream, opts);
}

const headers = {
  'content-type': 'text/event-stream',
  'cache-control': 'no-cache',
  // Keeps proxies such as nginx from holding pieces back.
  'x-accel-buffering': 'no',
  'x-vercel-ai-ui-message-stream': 'v1',
} as const;

async function* lines(stream: Source, opts: ChatOptions | undefined): AsyncGenerator<string> {
  for await (const chunk of chunks(stream, opts)) {
    yield `data: ${JSON.stringify(chunk)}\n\n`;
  }
  yield 'data: [DONE]\n\n';
}

/**
 * Turns a run into the response that `useChat` of the AI SDK expects. Return it
 * from a route of your own server. The id of the message is that of the run.
 *
 * The run goes on when the browser goes away, unless you pass the signal of the
 * request to `app.stream`.
 *
 * @param stream - From `app.stream`, or from `app.follow` for a run that has begun.
 * @param opts - What to show.
 * @returns A streaming response.
 *
 * @example
 * ```ts
 * export async function POST(req: Request) {
 *   const { messages } = await req.json();
 *   return respond(app.stream("chat", { messages: history(messages) }));
 * }
 * ```
 */
export function respond(stream: Source, opts?: ChatOptions): Response {
  const body = ReadableStream.from(lines(stream, opts)).pipeThrough(new TextEncoderStream());
  return new Response(body, { headers });
}

import { ValidationError } from '@lyen/core';
import type {
  Block,
  CallBlock,
  FileBlock,
  Message,
  ResultBlock,
  SourceBlock,
  TextBlock,
} from '@lyen/core';

type Bag = Readonly<Record<string, unknown>>;

function isbag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function wrong(why: string): ValidationError {
  return new ValidationError('messages', [{ message: why }]);
}

function text({ type, text: value }: Bag): readonly TextBlock[] {
  return type === 'text' && typeof value === 'string' && value !== ''
    ? [{ type: 'text', text: value }]
    : [];
}

const prefix = 'tool-';
const inline = /^data:[^,]*;base64,/u;
const web = /^https?:/iu;

function file({ url, mediaType: media, filename: name }: Bag): readonly FileBlock[] {
  if (typeof url !== 'string' || typeof media !== 'string') {
    throw wrong('A file needs a url and a mediaType');
  }
  if (!inline.test(url) && !web.test(url)) {
    throw wrong('The url of a file must start with https: or be base64 data');
  }
  const data = url.replace(inline, '');
  return [{ type: 'file', data, media, ...(typeof name === 'string' && { name }) }];
}

// The model may have made a file with an address that only its provider can open.
function made(part: Bag): readonly FileBlock[] {
  const { type, url } = part;
  return type === 'file' && typeof url === 'string' && (inline.test(url) || web.test(url))
    ? file(part)
    : [];
}

function source(part: Bag): readonly SourceBlock[] {
  const { type, sourceId: id, url, title, mediaType: media, filename: name } = part;
  if (typeof id !== 'string') {
    return [];
  }
  const base = { type: 'source', id, ...(typeof title === 'string' && { title }) } as const;
  if (type === 'source-url' && typeof url === 'string') {
    return [{ ...base, url }];
  }
  return type === 'source-document' && typeof media === 'string'
    ? [{ ...base, media, ...(typeof name === 'string' && { name }) }]
    : [];
}

type Used = { readonly call: CallBlock; readonly result: ResultBlock };

// A tool that has not finished is left out, because models refuse a call without a result. So is one
// that a provider ran, because it needs data back that the browser does not get.
function used(part: Bag): Used | undefined {
  const { type, toolCallId: id, state, input, output, errorText } = part;
  const own =
    typeof type === 'string' && type.startsWith(prefix) ? type.slice(prefix.length) : undefined;
  const name = type === 'dynamic-tool' ? part.toolName : own;
  const failed = state === 'output-error' || state === 'output-denied';
  if (typeof name !== 'string' || typeof id !== 'string' || part.providerExecuted === true) {
    return undefined;
  }
  if (!failed && state !== 'output-available') {
    return undefined;
  }
  const data = failed ? (errorText ?? 'The user declined') : output;
  return {
    call: { type: 'call', id, name, input },
    result: { type: 'result', id, name, data, failed },
  };
}

// Text after a tool belongs to the next answer of the model.
function assistant(parts: readonly Bag[]): readonly Message[] {
  const res: Message[] = [];
  const now = { words: [] as Block[], tools: [] as Used[] };
  function flush(): void {
    const { words, tools } = now;
    if (words.length + tools.length > 0) {
      const calls = tools.map(({ call }) => call);
      res.push({ role: 'assistant', content: [...words, ...calls] });
    }
    if (tools.length > 0) {
      res.push({ role: 'tool', content: tools.map(({ result }) => result) });
    }
    Object.assign(now, { words: [], tools: [] });
  }
  for (const part of parts) {
    const words = [...text(part), ...source(part), ...made(part)];
    const tool = used(part);
    if (part.type === 'step-start' || (words.length > 0 && now.tools.length > 0)) {
      flush();
    }
    now.words.push(...words);
    if (tool) {
      now.tools.push(tool);
    }
  }
  flush();
  return res;
}

function message(value: unknown): readonly Message[] {
  if (!isbag(value) || !Array.isArray(value.parts)) {
    throw wrong('Each message needs a role and parts');
  }
  const { role } = value;
  const parts = value.parts.filter((part) => isbag(part));
  if (role === 'assistant') {
    return assistant(parts);
  }
  if (role === 'user') {
    const content = parts.flatMap((part): readonly (TextBlock | FileBlock)[] =>
      part.type === 'file' ? file(part) : text(part),
    );
    return content.length > 0 ? [{ role, content }] : [];
  }
  if (role === 'system') {
    return [];
  }
  throw wrong('The role of a message must be user or assistant');
}

/**
 * Reads the messages that `useChat` of the AI SDK sends. They come from a
 * browser, so this checks them, and leaves out system messages, which could
 * change what an agent does. Throws a `ValidationError` if they are invalid.
 *
 * A browser can also make up what the agent or its tools said. An agent with
 * memory only needs the last message and a `thread`, and reads the rest from
 * its own store.
 *
 * @param messages - The `messages` of the request.
 * @returns Messages for an agent.
 *
 * @example
 * ```ts
 * const { id, messages } = await req.json();
 * const stream = app.stream("chat", { messages: history(messages.slice(-1)), thread: id });
 * ```
 */
export function history(messages: unknown): readonly Message[] {
  if (!Array.isArray(messages)) {
    throw wrong('Expected a list of messages');
  }
  return messages.flatMap((item: unknown) => message(item));
}

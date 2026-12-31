import type { Attributes } from '@opentelemetry/api';

/** Changes a text before it is sent, for example to remove personal data. */
export type Clean = (text: string) => string;

type Data = Readonly<Record<string, unknown>>;

const reasons: Data = { calls: 'tool_call', filter: 'content_filter' };

export function isdata(value: unknown): value is Data {
  return typeof value === 'object' && value !== null;
}

function list(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

const cfg = { long: 1000 } as const;

// Providers put encrypted pages and whole images into what their tools return.
function brief(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.length > cfg.long && !/\s/u.test(value) ? `[${value.length} characters]` : value;
  }
  if (Array.isArray(value)) {
    return value.map((item: unknown) => brief(item));
  }
  return isdata(value)
    ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, brief(item)]))
    : value;
}

// A block in the form of OpenTelemetry. Files are only named, because they are large.
function part(block: unknown): Data {
  if (!isdata(block)) {
    return { type: 'text', content: block };
  }
  const { type, id, name } = block;
  if (type === 'text' || type === 'reasoning') {
    return { type, content: block.text };
  }
  if (type === 'file') {
    return { type, mime_type: block.media, name };
  }
  if (type === 'call') {
    return { type: 'tool_call', id, name, arguments: block.input };
  }
  if (type === 'source') {
    return { type, id, title: block.title, uri: block.url, mime_type: block.media, name };
  }
  return type === 'result'
    ? {
        type: 'tool_call_response',
        id,
        response: block.by === undefined ? block.data : brief(block.data),
        ...(block.files !== undefined && { files: list(block.files).map((file) => part(file)) }),
      }
    : { type: String(type) };
}

function parts(content: unknown): readonly Data[] {
  return typeof content === 'string'
    ? [{ type: 'text', content }]
    : list(content).map((block) => part(block));
}

function written(messages: unknown): readonly Data[] {
  return list(messages)
    .filter((message) => isdata(message))
    .map(({ role, content }) => ({ role, parts: parts(content) }));
}

function said(content: unknown, reason: unknown): readonly Data[] {
  const finish = reasons[String(reason)] ?? reason;
  return [{ role: 'assistant', parts: parts(content), finish_reason: finish }];
}

// An agent takes a text, a prompt or messages.
function asked(input: unknown): readonly Data[] {
  const { messages, prompt = input }: Data = isdata(input) ? input : {};
  return messages === undefined ? [{ role: 'user', parts: parts(prompt) }] : written(messages);
}

export type Kind = 'tool' | 'agent' | 'model';

export function given(kind: Kind, input: unknown): Data {
  if (kind === 'tool') {
    return { 'gen_ai.tool.call.arguments': input };
  }
  if (kind === 'agent') {
    return { 'gen_ai.input.messages': asked(input) };
  }
  const all = written(isdata(input) ? input.messages : []);
  const system = all.filter(({ role }) => role === 'system').flatMap((message) => message.parts);
  return {
    'gen_ai.system_instructions': system.length > 0 ? system : undefined,
    'gen_ai.input.messages': all.filter(({ role }) => role !== 'system'),
  };
}

export function returned(kind: Kind, output: unknown, reason: unknown): Data {
  if (output === undefined) {
    return {};
  }
  if (kind === 'tool') {
    return { 'gen_ai.tool.call.result': output };
  }
  const { content, text, reason: why = reason }: Data = isdata(output) ? output : {};
  return { 'gen_ai.output.messages': said(content ?? text, why) };
}

// A picture in what a tool returned is as large as one in a message.
function light(value: unknown): unknown {
  if (!isdata(value) || value.type !== 'file' || typeof value.media !== 'string') {
    return value;
  }
  const { data: _data, ...rest } = value;
  return rest;
}

/**
 * Writes content as attributes. What cannot be cleaned or written is left out,
 * because a trace must neither leak nor fail the run.
 *
 * @param data - The values by the name of their attribute.
 * @param clean - Changes every text in them, but not the names of fields.
 * @returns The attributes, or a mark that it failed.
 */
export function write(data: Data, clean: Clean): Attributes {
  try {
    return Object.fromEntries(
      Object.entries(data).flatMap(([key, value]) => {
        const text = JSON.stringify(value, (_key, item: unknown) =>
          typeof item === 'string' ? clean(item) : light(item),
        );
        return text === undefined ? [] : [[key, text] as const];
      }),
    );
  } catch {
    return { 'lyen.content': 'failed' };
  }
}

/**
 * Writes the comment of a person as an attribute. If it cannot be cleaned, it is left out.
 *
 * @param comment - What they wrote.
 * @param clean - Changes the text.
 * @returns The attribute, or a mark that it failed.
 */
export function explained(comment: string, clean: Clean): Attributes {
  try {
    return { 'gen_ai.evaluation.explanation': clean(comment) };
  } catch {
    return { 'lyen.content': 'failed' };
  }
}

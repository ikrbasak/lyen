import { isaddress, items, known, need, record, words } from '#src/json';
import type { Json } from '#src/json';
import { chosen, declared, listed, named, shaped, signed, unique } from '#src/openai';
import type { Received } from '#src/types';

const fields = [
  'model',
  'messages',
  'stream',
  'stream_options',
  'tools',
  'tool_choice',
  'response_format',
  'temperature',
  'top_p',
  'max_tokens',
  'stop',
  'seed',
  'user',
  'reasoning_effort',
];

function part(value: unknown, at: string): void {
  const from = record(value, at);
  if (from.type === 'text') {
    words(from.text, `${at}.text`);
  } else if (from.type === 'image_url') {
    const { url } = record(from.image_url, `${at}.image_url`);
    need(
      isaddress(words(url, `${at}.image_url.url`), /^image\/(?:png|jpeg|gif|webp)$/u),
      'You uploaded an unsupported image. Please make sure your image is valid.',
      { at, code: 'invalid_image_url' },
    );
  } else {
    need(from.type === 'file', `Invalid value: '${String(from.type)}'.`, { at });
    const file = record(from.file, `${at}.file`);
    words(file.filename, `${at}.file.filename`);
    need(
      isaddress(words(file.file_data, `${at}.file.file_data`), /^application\/pdf$/u),
      `Invalid file data: '${at}.file.file_data'.`,
      { at },
    );
  }
}

function content(value: unknown, at: string): void {
  if (typeof value === 'string') {
    return;
  }
  const all = items(value, at);
  need(all.length > 0, `Invalid '${at}': empty array.`, { at });
  for (const [place, item] of all.entries()) {
    part(item, `${at}[${place}]`);
  }
}

function call(value: unknown, at: string): string {
  const from = record(value, at);
  known(from, ['id', 'type', 'function', 'index', 'extra_content'], `${at}.`);
  need(from.type === 'function', `Invalid value: '${String(from.type)}'.`, { at });
  const { name, arguments: input } = record(from.function, `${at}.function`);
  named(name, `${at}.function.name`);
  words(input, `${at}.function.arguments`);
  return words(from.id, `${at}.id`);
}

// The calls that wait for a result. They have to come right after the message.
function assistant(from: Json, at: string): ReadonlySet<string> {
  known(from, ['role', 'content', 'tool_calls', 'reasoning_content', 'refusal'], `${at}.`);
  if (from.tool_calls === undefined) {
    content(from.content, `${at}.content`);
    return new Set();
  }
  const all = items(from.tool_calls, `${at}.tool_calls`);
  need(all.length > 0, `Invalid '${at}.tool_calls': empty array.`, { at });
  if (from.content !== null && from.content !== undefined) {
    content(from.content, `${at}.content`);
  }
  const ids = all.map((item, place) => call(item, `${at}.tool_calls[${place}]`));
  need(new Set(ids).size === ids.length, `Duplicate value for 'tool_call_id' in '${at}'.`, { at });
  return new Set(ids);
}

function answered(open: ReadonlySet<string>): void {
  need(
    open.size === 0,
    `An assistant message with 'tool_calls' must be followed by tool messages responding to each 'tool_call_id'. The following tool_call_ids did not have response messages: ${[...open].join(', ')}`,
    { at: 'messages' },
  );
}

function messages(value: unknown): void {
  let open: ReadonlySet<string> = new Set();
  const all = items(value, 'messages');
  need(all.length > 0, "Invalid 'messages': empty array.", { at: 'messages' });
  for (const [place, item] of all.entries()) {
    const at = `messages[${place}]`;
    const from = record(item, at);
    if (from.role === 'tool') {
      known(from, ['role', 'content', 'tool_call_id'], `${at}.`);
      const id = words(from.tool_call_id, `${at}.tool_call_id`);
      need(
        open.has(id),
        "Invalid parameter: messages with role 'tool' must be a response to a preceding message with 'tool_calls'.",
        { at: `${at}.role` },
      );
      content(from.content, `${at}.content`);
      open = new Set([...open].filter((other) => other !== id));
    } else {
      answered(open);
      need(
        ['system', 'developer', 'user', 'assistant'].includes(String(from.role)),
        `Invalid value: '${String(from.role)}'.`,
        { at: `${at}.role` },
      );
      if (from.role === 'assistant') {
        open = assistant(from, at);
      } else {
        known(from, ['role', 'content', 'name'], `${at}.`);
        content(from.content, `${at}.content`);
      }
    }
  }
  answered(open);
}

export function check(req: Received): void {
  const { body } = req;
  signed(req);
  known(body, fields);
  words(body.model, 'model');
  need(body.stream === true, 'This server only streams.');
  messages(body.messages);
  const names = listed(body.tools).map((value, place) => {
    const at = `tools[${place}]`;
    const tool = record(value, at);
    need(tool.type === 'function', `Invalid value: '${String(tool.type)}'.`, { at });
    return declared(record(tool.function, `${at}.function`), `${at}.function.`);
  });
  unique(names);
  const choice = body.tool_choice;
  const picked = typeof choice === 'object' ? record(choice, 'tool_choice').function : {};
  chosen(choice, record(picked, 'tool_choice.function').name, names);
  const format = record(body.response_format ?? {}, 'response_format');
  shaped(format, record(format.json_schema ?? {}, 'response_format.json_schema'), {
    at: 'response_format',
    said: body.messages,
  });
}

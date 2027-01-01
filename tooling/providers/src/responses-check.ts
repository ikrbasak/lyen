import { isaddress, items, known, need, record, words } from '#src/json';
import type { Json } from '#src/json';
import { chosen, declared, listed, named, shaped, signed, unique } from '#src/openai';
import type { Received, Seen } from '#src/types';

const fields = [
  'model',
  'input',
  'instructions',
  'stream',
  'store',
  'include',
  'tools',
  'tool_choice',
  'text',
  'temperature',
  'top_p',
  'max_output_tokens',
  'reasoning',
  'parallel_tool_calls',
  'service_tier',
  'metadata',
  'user',
];

const limits = { tokens: 16, id: 64 } as const;

function part(value: unknown, at: string): void {
  const from = record(value, at);
  if (from.type === 'input_text') {
    words(from.text, `${at}.text`);
  } else if (from.type === 'input_image') {
    need(
      isaddress(words(from.image_url, `${at}.image_url`), /^image\/(?:png|jpeg|gif|webp)$/u),
      `Invalid '${at}.image_url'. Expected a valid URL or a base64-encoded data URL with an image MIME type.`,
      { at: `${at}.image_url`, code: 'invalid_value' },
    );
  } else {
    need(from.type === 'input_file', `Invalid value: '${String(from.type)}'.`, { at });
    need(
      from.file_data === undefined || typeof from.filename === 'string',
      `Missing required parameter: '${at}.filename'.`,
      { at },
    );
    need(
      isaddress(String(from.file_data ?? from.file_url), /^application\/pdf$/u),
      `Invalid '${at}.file_data'. Expected a base64-encoded data URL with an application/pdf MIME type.`,
      { at },
    );
  }
}

function said(item: Json, at: string): void {
  need(
    ['user', 'assistant', 'system', 'developer'].includes(String(item.role)),
    `Invalid value: '${String(item.role)}'.`,
    { at: `${at}.role` },
  );
  known(item, ['type', 'role', 'content', 'phase'], `${at}.`);
  if (typeof item.content === 'string') {
    return;
  }
  const all = items(item.content, `${at}.content`);
  need(item.role !== 'assistant', `Invalid value for '${at}.content'.`, { at });
  for (const [place, value] of all.entries()) {
    part(value, `${at}.content[${place}]`);
  }
}

type Talk = { readonly calls: Set<string>; readonly open: Set<string>; readonly refs: Set<string> };

function called(item: Json, at: string, { calls, open }: Talk): void {
  known(item, ['type', 'id', 'call_id', 'name', 'arguments', 'status'], `${at}.`);
  const id = words(item.call_id, `${at}.call_id`);
  need(id.length <= limits.id, `Invalid '${at}.call_id': string too long.`, { at });
  need(!calls.has(id), `Duplicate item found with call_id ${id}.`, { at });
  named(item.name, `${at}.name`);
  words(item.arguments, `${at}.arguments`);
  calls.add(id);
  open.add(id);
}

function returned(item: Json, at: string, { open }: Talk): void {
  known(item, ['type', 'id', 'call_id', 'output', 'status'], `${at}.`);
  const id = words(item.call_id, `${at}.call_id`);
  need(open.delete(id), `No tool call found for function call output with call_id ${id}.`, {
    at: 'input',
  });
  if (typeof item.output !== 'string') {
    for (const [place, value] of items(item.output, `${at}.output`).entries()) {
      part(value, `${at}.output[${place}]`);
    }
  }
}

function thought(item: Json, at: string, { kept }: Seen): void {
  known(item, ['type', 'id', 'encrypted_content', 'summary', 'content', 'status'], `${at}.`);
  items(item.summary, `${at}.summary`);
  const old = kept.get(String(item.encrypted_content));
  need(
    old !== undefined && old.id === item.id,
    `The encrypted content for item ${String(item.id)} could not be verified. Reason: Encrypted content could not be decrypted or parsed.`,
    { at, code: 'invalid_encrypted_content' },
  );
}

function referred(item: Json, seen: Seen, { refs }: Talk): string {
  const id = words(item.id, 'input.id');
  const old = seen.kept.get(id);
  need(
    old !== undefined,
    `Item with id '${id}' not found. Items are not persisted when \`store\` is set to false. Try again with \`store\` set to true, or remove this item from your input.`,
    { at: 'input' },
  );
  need(
    !refs.has(id),
    `Duplicate item found with id ${id}. Remove duplicate items from your input.`,
  );
  need(
    old.after === undefined || refs.has(old.after),
    `Item '${id}' of type '${old.type}' was provided without its required 'reasoning' item: '${old.after}'.`,
    { at: 'input' },
  );
  refs.add(id);
  return old.type ?? '';
}

function entry(value: unknown, at: string, { seen, talk }: { seen: Seen; talk: Talk }): string {
  const from = record(value, at);
  const { type = 'message' } = from;
  if (type === 'item_reference') {
    return referred(from, seen, talk);
  }
  if (type === 'function_call') {
    called(from, at, talk);
  } else if (type === 'function_call_output') {
    returned(from, at, talk);
  } else if (type === 'reasoning') {
    thought(from, at, seen);
  } else {
    need(type === 'message', `Invalid value: '${String(type)}'.`, { at: `${at}.type` });
    said(from, at);
  }
  return type === 'message' ? String(from.role) : type;
}

// Thoughts belong to what the model did next.
const next = new Set(['assistant', 'message', 'function_call', 'reasoning']);

function input(value: unknown, seen: Seen): void {
  const talk: Talk = { calls: new Set(), open: new Set(), refs: new Set() };
  const all = items(value, 'input');
  need(all.length > 0, "Missing required parameter: 'input'.", { at: 'input' });
  const kinds = all.map((from, at) => entry(from, `input[${at}]`, { seen, talk }));
  for (const [at, kind] of kinds.entries()) {
    need(
      kind !== 'reasoning' || next.has(kinds[at + 1] ?? ''),
      `Item ${at} of type 'reasoning' was provided without its required following item.`,
      { at: 'input' },
    );
  }
  const [open] = talk.open;
  need(open === undefined, `No tool output found for function call ${open}.`, { at: 'input' });
}

export function check(req: Received, seen: Seen): void {
  const { body } = req;
  signed(req);
  known(body, fields);
  words(body.model, 'model');
  need(body.stream === true, 'This server only streams.');
  input(body.input, seen);
  const tools = listed(body.tools).map((tool, at) => record(tool, `tools[${at}]`));
  const names = tools.map((tool, at) => {
    need(tool.type === 'function', `Invalid value: '${String(tool.type)}'.`, { at: 'tools' });
    return declared(tool, `tools[${at}].`);
  });
  unique(names);
  const choice = body.tool_choice;
  chosen(choice, typeof choice === 'object' ? record(choice, 'tool_choice').name : '', names);
  const format = record(record(body.text ?? {}, 'text').format ?? {}, 'text.format');
  shaped(format, format, { at: 'text.format', said: body.input });
  const { max_output_tokens: tokens = limits.tokens } = body;
  need(
    typeof tokens === 'number' && tokens >= limits.tokens,
    `Invalid 'max_output_tokens': integer below minimum value. Expected a value >= ${limits.tokens}, but got ${JSON.stringify(tokens)} instead.`,
    { at: 'max_output_tokens' },
  );
}

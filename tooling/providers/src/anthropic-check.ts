import { isbase64, items, known, need, record, words } from '#src/json';
import type { Json } from '#src/json';
import { problem } from '#src/schema';
import type { Received, Seen } from '#src/types';

const fields = [
  'model',
  'messages',
  'max_tokens',
  'system',
  'stream',
  'temperature',
  'top_p',
  'top_k',
  'stop_sequences',
  'thinking',
  'output_config',
  'tools',
  'tool_choice',
  'metadata',
  'service_tier',
  'cache_control',
];

const toolfields = [
  'name',
  'type',
  'description',
  'input_schema',
  'strict',
  'eager_input_streaming',
  'cache_control',
];

function written(value: unknown, at: string): void {
  need(value !== '', `${at}: text content blocks must be non-empty`);
  need(
    words(value, at).trim() !== '',
    `${at}: text content blocks must contain non-whitespace text`,
  );
}

function source(value: unknown, at: string, media: RegExp): void {
  const from = record(value, at);
  if (from.type === 'url') {
    need(/^https?:/u.test(String(from.url)), `${at}.url: Only HTTPS URLs are supported.`);
    return;
  }
  need(from.type === 'base64', `${at}: Input tag '${String(from.type)}' is not known`);
  need(media.test(String(from.media_type)), `${at}.base64.media_type: Input should be another one`);
  need(isbase64(from.data), `${at}.base64.data: Invalid base64 data`);
}

// What people and tools can send.
function given(from: Json, at: string): void {
  if (from.type === 'text') {
    written(from.text, at);
  } else if (from.type === 'image') {
    source(from.source, `${at}.image.source`, /^image\/(?:png|jpeg|gif|webp)$/u);
  } else {
    need(from.type === 'document', `${at}: Input tag '${String(from.type)}' is not known`);
    source(from.source, `${at}.document.source`, /^application\/pdf$/u);
  }
}

function result(from: Json, at: string): string {
  known(from, ['type', 'tool_use_id', 'content', 'is_error', 'cache_control'], `${at}.`);
  if (typeof from.content !== 'string' && from.content !== undefined) {
    for (const [place, item] of items(from.content, `${at}.content`).entries()) {
      given(record(item, at), `${at}.content.${place}`);
    }
  }
  return words(from.tool_use_id, `${at}.tool_use_id`);
}

function use(from: Json, at: string): string {
  known(from, ['type', 'id', 'name', 'input', 'cache_control'], `${at}.`);
  const id = words(from.id, `${at}.tool_use.id`);
  need(
    /^[a-zA-Z0-9_-]+$/u.test(id),
    `${at}.tool_use.id: String should match pattern '^[a-zA-Z0-9_-]+$'`,
  );
  words(from.name, `${at}.tool_use.name`);
  record(from.input, `${at}.tool_use.input`);
  return id;
}

function thought(from: Json, at: string, { kept }: Seen): string {
  const mark = words(from.signature ?? from.data, `${at}.signature`);
  const old = kept.get(mark);
  need(old !== undefined, `${at}: Invalid \`signature\` in \`thinking\` block`);
  need(
    old.thinking === from.thinking,
    `${at}: \`thinking\` or \`redacted_thinking\` blocks in the latest assistant message cannot be modified. These blocks must remain as they were in the original response.`,
  );
  return mark;
}

type Turn = {
  readonly role: unknown;
  readonly uses: readonly string[];
  readonly results: readonly string[];
  readonly marks: readonly string[];
};

type Lists = Readonly<Record<'uses' | 'results' | 'marks', string[]>>;

// A block that the model wrote.
function made(block: Json, at: string, { res, seen }: { res: Lists; seen: Seen }): void {
  if (block.type === 'tool_use') {
    res.uses.push(use(block, at));
  } else if (block.type === 'thinking' || block.type === 'redacted_thinking') {
    res.marks.push(thought(block, at, seen));
  } else {
    need(block.type === 'text', `${at}: Input tag '${String(block.type)}' is not known`);
    written(block.text, at);
  }
}

function sent(block: Json, at: string, { res, first }: { res: Lists; first: boolean }): void {
  if (block.type === 'tool_result') {
    need(first, `${at}: \`tool_result\` blocks must come first`);
    res.results.push(result(block, at));
  } else {
    given(block, at);
  }
}

function turn(value: unknown, at: string, seen: Seen): Turn {
  const from = record(value, at);
  known(from, ['role', 'content'], `${at}.`);
  need(
    from.role === 'user' || from.role === 'assistant',
    `${at}.role: Input should be 'user' or 'assistant'`,
  );
  const mine = from.role === 'assistant';
  const res: Lists = { uses: [], results: [], marks: [] };
  if (typeof from.content === 'string') {
    written(from.content, at);
    return { role: from.role, ...res };
  }
  const all = items(from.content, `${at}.content`);
  need(all.length > 0, `${at}: all messages must have non-empty content`);
  for (const [place, item] of all.entries()) {
    const block = record(item, `${at}.content.${place}`);
    if (mine) {
      made(block, `${at}.content.${place}`, { res, seen });
    } else {
      sent(block, `${at}.content.${place}`, { res, first: res.results.length === place });
    }
  }
  return { role: from.role, ...res };
}

const none: Turn = { role: undefined, uses: [], results: [], marks: [] };

function paired(turns: readonly Turn[]): void {
  for (const [at, { role, uses, results }] of turns.entries()) {
    const before = turns[at - 1] ?? none;
    const after = turns[at + 1] ?? none;
    need(
      role !== before.role,
      `messages.${at}: roles must alternate between "user" and "assistant"`,
    );
    const lost = uses.filter((id) => !after.results.includes(id));
    need(
      lost.length === 0,
      `messages.${at}: \`tool_use\` ids were found without \`tool_result\` blocks immediately after: ${lost.join(', ')}. Each \`tool_use\` block must have a corresponding \`tool_result\` block in the next message.`,
    );
    const extra = results.find((id) => !before.uses.includes(id));
    need(
      extra === undefined,
      `messages.${at}: unexpected \`tool_use_id\` found in \`tool_result\` blocks: ${extra}. Each \`tool_result\` block must have a corresponding \`tool_use\` block in the previous message.`,
    );
    need(
      new Set(results).size === results.length,
      `messages.${at}: each tool_use must have a single result. Found multiple \`tool_result\` blocks with the same id`,
    );
    need(new Set(uses).size === uses.length, `messages.${at}: \`tool_use\` ids must be unique`);
  }
}

// Thoughts that led to a call have to come back with its result.
function whole(turns: readonly Turn[], { kept }: Seen): void {
  const [asked = none, last = none] = turns.slice(-2);
  for (const id of last.results.length > 0 ? asked.uses : []) {
    const mark = kept.get(id)?.after;
    need(
      mark === undefined || asked.marks.includes(mark),
      `messages.${turns.length - 2}.content.0.type: Expected \`thinking\` or \`redacted_thinking\`, but found \`tool_use\`. When \`thinking\` is enabled, a final \`assistant\` message must start with a thinking block.`,
    );
  }
}

function toolnames(value: unknown): readonly string[] {
  const names = items(value ?? [], 'tools').map((item, at) => {
    const tool = record(item, `tools.${at}`);
    known(tool, toolfields, `tools.${at}.`);
    const name = words(tool.name, `tools.${at}.name`);
    need(
      /^[a-zA-Z0-9_-]{1,128}$/u.test(name),
      `tools.${at}.custom.name: String should match pattern '^[a-zA-Z0-9_-]{1,128}$'`,
    );
    need(
      record(tool.input_schema, `tools.${at}.custom.input_schema`).type === 'object',
      `tools.${at}.custom.input_schema.type: Input should be 'object'`,
    );
    return name;
  });
  need(new Set(names).size === names.length, 'tools: Tool names must be unique.');
  return names;
}

function chosen(value: unknown, names: readonly string[]): void {
  if (value === undefined) {
    return;
  }
  const { type, name } = record(value, 'tool_choice');
  need(names.length > 0, 'tool_choice: may only be specified while providing tools');
  need(
    ['auto', 'any', 'none', 'tool'].includes(String(type)),
    'tool_choice: Input tag is not known',
  );
  need(
    type !== 'tool' || names.includes(String(name)),
    `Tool '${String(name)}' not found in provided tools`,
  );
}

function talk(value: unknown, seen: Seen): void {
  const all = items(value, 'messages');
  need(all.length > 0, 'messages: at least one message is required');
  const turns = all.map((item, at) => turn(item, `messages.${at}`, seen));
  need(turns[0]?.role === 'user', 'messages: first message must use the "user" role');
  need(
    turns.at(-1)?.role === 'user',
    'This model does not support assistant message prefill. The conversation must end with a user message.',
  );
  paired(turns);
  whole(turns, seen);
}

function shaped(config: unknown): void {
  const { format } = record(config ?? {}, 'output_config');
  if (format !== undefined) {
    const { type, schema } = record(format, 'output_config.format');
    need(type === 'json_schema', 'output_config.format.type: Input should be json_schema');
    const wrong = problem(schema, { every: false });
    need(wrong === undefined, `output_config.format.schema: ${wrong}`);
  }
}

export function check({ headers, body }: Received, seen: Seen): void {
  need(
    typeof headers['x-api-key'] === 'string' || typeof headers.authorization === 'string',
    'x-api-key header is required',
    { status: 401 },
  );
  need(typeof headers['anthropic-version'] === 'string', 'anthropic-version: header is required');
  known(body, fields);
  words(body.model, 'model');
  need(typeof body.max_tokens === 'number', 'max_tokens: Field required');
  need(body.stream === true, 'This server only streams.');
  for (const [at, item] of items(body.system ?? [], 'system').entries()) {
    written(record(item, 'system').text, `system.${at}`);
  }
  talk(body.messages, seen);
  chosen(body.tool_choice, toolnames(body.tools));
  shaped(body.output_config);
}

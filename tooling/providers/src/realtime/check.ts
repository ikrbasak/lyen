import { isbase64, items, known, need, record, words } from '#src/json';
import type { Json } from '#src/json';
import { declared, named } from '#src/openai';

// What the Realtime API of OpenAI takes, as these pages describe it:
// https://developers.openai.com/api/reference/resources/realtime/client-events
// https://developers.openai.com/api/docs/guides/realtime-conversations

export type Intent = 'realtime' | 'transcription';

const limits = { id: 32, tokens: 4096, text: 1_048_576 } as const;

const fields = {
  realtime: [
    'type',
    'model',
    'instructions',
    'output_modalities',
    'audio',
    'tools',
    'tool_choice',
    'max_output_tokens',
    'truncation',
    'tracing',
    'include',
    'reasoning',
    'parallel_tool_calls',
  ],
  transcription: ['type', 'audio', 'include'],
} as const;

const turns = [
  'type',
  'threshold',
  'prefix_padding_ms',
  'silence_duration_ms',
  'idle_timeout_ms',
  'eagerness',
  'create_response',
  'interrupt_response',
];

function format(value: unknown, at: string): void {
  if (value === undefined) {
    return;
  }
  const { type, rate } = record(value, at);
  need(
    type === 'audio/pcmu' || type === 'audio/pcma' || (type === 'audio/pcm' && rate === 24_000),
    `Invalid value for '${at}'. Only 24kHz PCM and G.711 are supported.`,
    { at },
  );
}

function input(value: unknown): void {
  const at = 'session.audio.input';
  const from = record(value, at);
  known(from, ['format', 'noise_reduction', 'transcription', 'turn_detection'], `${at}.`);
  format(from.format, `${at}.format`);
  if (from.transcription !== undefined && from.transcription !== null) {
    const ear = record(from.transcription, `${at}.transcription`);
    known(
      ear,
      ['model', 'language', 'languages', 'prompt', 'keywords', 'delay'],
      `${at}.transcription.`,
    );
    words(ear.model, `${at}.transcription.model`);
    need(
      ear.language === undefined || ear.languages === undefined,
      "Only one of 'language' and 'languages' can be set.",
      { at: `${at}.transcription` },
    );
  }
  if (from.turn_detection !== undefined && from.turn_detection !== null) {
    const turn = record(from.turn_detection, `${at}.turn_detection`);
    known(turn, turns, `${at}.turn_detection.`);
    need(
      turn.type === 'server_vad' || turn.type === 'semantic_vad',
      `Invalid value: '${String(turn.type)}'.`,
      { at: `${at}.turn_detection.type` },
    );
  }
}

function output(value: unknown, at: string): void {
  if (value === undefined) {
    return;
  }
  const from = record(value, at);
  known(from, ['format', 'voice', 'speed'], `${at}.`);
  format(from.format, `${at}.format`);
}

function modalities(value: unknown, at: string): void {
  need(
    value === undefined || ['["audio"]', '["text"]'].includes(JSON.stringify(value)),
    `Invalid modalities: ${JSON.stringify(value)}. Supported combinations are: ['text'] and ['audio'].`,
    { at },
  );
}

const choices: ReadonlySet<unknown> = new Set(['auto', 'none', 'required']);

function offered(from: Json, at: string): void {
  const all = from.tools === undefined ? [] : items(from.tools, `${at}.tools`);
  const names = all.map((tool, place) => {
    const one = record(tool, `${at}.tools[${place}]`);
    need(one.type === 'function' && one.strict === undefined, 'Invalid tool.', {
      at: `${at}.tools[${place}]`,
    });
    return declared(one, `${at}.tools[${place}].`);
  });
  const { tool_choice: choice } = from;
  const one = typeof choice === 'object' && choice !== null ? record(choice, at).name : undefined;
  need(
    choice === undefined || choices.has(choice) || (typeof one === 'string' && names.includes(one)),
    `Invalid value for '${at}.tool_choice'.`,
    { at: `${at}.tool_choice` },
  );
}

/**
 * Checks the settings of a session.
 *
 * @param value - What the client sent as `session`.
 * @param intent - Which kind of session it is.
 * @returns The settings.
 */
export function checksession(value: unknown, intent: Intent): Json {
  const from = record(value, 'session');
  need(from.type === intent, `Invalid value for 'session.type': '${String(from.type)}'.`, {
    at: 'session.type',
  });
  known(from, fields[intent], 'session.');
  modalities(from.output_modalities, 'session.output_modalities');
  offered(from, 'session');
  if (from.audio !== undefined) {
    const audio = record(from.audio, 'session.audio');
    known(audio, intent === 'realtime' ? ['input', 'output'] : ['input'], 'session.audio.');
    if (audio.input !== undefined) {
      input(audio.input);
    }
    output(audio.output, 'session.audio.output');
  }
  return from;
}

/**
 * Checks what an answer was asked for with.
 *
 * @param value - What the client sent as `response`.
 * @returns The settings.
 */
export function checkresponse(value: unknown): Json {
  const from = value === undefined ? {} : record(value, 'response');
  known(
    from,
    [
      'conversation',
      'input',
      'instructions',
      'max_output_tokens',
      'metadata',
      'output_modalities',
      'audio',
      'parallel_tool_calls',
      'reasoning',
      'tool_choice',
      'tools',
    ],
    'response.',
  );
  modalities(from.output_modalities, 'response.output_modalities');
  offered(from, 'response');
  const { max_output_tokens: most = 'inf', instructions = '' } = from;
  words(instructions, 'response.instructions');
  need(
    most === 'inf' ||
      (Number.isInteger(most) && Number(most) >= 1 && Number(most) <= limits.tokens),
    "Invalid value for 'response.max_output_tokens'.",
    { at: 'response.max_output_tokens' },
  );
  return from;
}

const parts: Readonly<Record<string, readonly string[]>> = {
  system: ['input_text'],
  user: ['input_text', 'input_audio', 'input_image'],
  assistant: ['output_text'],
};

function message(from: Json): void {
  known(from, ['id', 'type', 'role', 'content', 'status', 'object'], 'item.');
  const kinds = parts[String(from.role)];
  need(kinds !== undefined, `Invalid value: '${String(from.role)}'.`, { at: 'item.role' });
  const all = items(from.content, 'item.content');
  need(all.length > 0, "Invalid 'item.content': empty array.", { at: 'item.content' });
  for (const [place, value] of all.entries()) {
    const at = `item.content[${place}]`;
    const part = record(value, at);
    need(kinds.includes(String(part.type)), `Invalid value: '${String(part.type)}'.`, { at });
    if (part.type !== 'input_audio' && part.type !== 'input_image') {
      words(part.text, `${at}.text`);
    }
  }
}

/**
 * Checks an item that a client adds to the conversation.
 *
 * @param value - The item.
 * @returns The item.
 */
export function checkitem(value: unknown): Json {
  const from = record(value, 'item');
  if (from.id !== undefined) {
    const id = words(from.id, 'item.id');
    const fine = /^[a-zA-Z0-9_-]+$/u.test(id) && id.length <= limits.id && id !== 'root';
    need(fine, "Invalid 'item.id'.", { at: 'item.id' });
  }
  if (from.type === 'message') {
    message(from);
    return from;
  }
  const call = from.type === 'function_call';
  need(call || from.type === 'function_call_output', `Invalid value: '${String(from.type)}'.`, {
    at: 'item.type',
  });
  const id = words(from.call_id, 'item.call_id');
  need(id.length > 0 && id.length <= limits.id, "Invalid 'item.call_id': string too long.", {
    at: 'item.call_id',
  });
  known(
    from,
    ['id', 'type', 'call_id', 'status', 'object', ...(call ? ['name', 'arguments'] : ['output'])],
    'item.',
  );
  if (call) {
    named(from.name, 'item.name');
  }
  const text = words(call ? from.arguments : from.output, 'item');
  need(text.length <= limits.text, "Invalid 'item': string too long.", { at: 'item' });
  return from;
}

/**
 * Checks a piece of sound.
 *
 * @param value - What the client sent as `audio`.
 * @returns The samples.
 */
export function checkaudio(value: unknown): Buffer {
  need(isbase64(value), "Invalid 'audio'. Expected base64-encoded audio bytes.", { at: 'audio' });
  const data = Buffer.from(value, 'base64');
  need(data.length % 2 === 0, "Invalid 'audio'. Expected whole samples of 16 bits.", {
    at: 'audio',
  });
  return data;
}

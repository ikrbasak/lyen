import type { ModelPart } from '@lyen/core';
import type { LivePart } from '#src/live';
import { calling } from '#src/realtime/lines';
import { count, inside, many, parse, trouble, word } from '#src/realtime/wire';
import type { Json } from '#src/realtime/wire';

// Bytes in a millisecond: 24,000 samples a second, of 16 bits each.
const cfg = { media: 'audio/pcm;rate=24000', bytes: 48 } as const;

/** What a finished answer consists of. */
export type Done = {
  readonly parts: readonly LivePart[];
  /** What the items in it say, by their id. */
  readonly keys: readonly (readonly [id: string, key: string])[];
  /** Why it is no whole answer. */
  readonly error?: Error;
};

/**
 * Reads a piece of an answer.
 *
 * @param event - What the server sent.
 * @returns The piece, if it is one.
 */
export function piece(event: Json): LivePart | undefined {
  const delta = word(event, 'delta');
  if (event.type === 'response.output_audio.delta') {
    const data = Buffer.from(delta, 'base64');
    return { type: 'sound', data, media: cfg.media, ms: data.length / cfg.bytes };
  }
  return event.type === 'response.output_audio_transcript.delta' ||
    event.type === 'response.output_text.delta'
    ? { type: 'text', text: delta, block: word(event, 'item_id') }
    : undefined;
}

// A model can write broken JSON. The text then fails the check of the tool, and the model reads why.
function decode(text: string): unknown {
  return text === '' ? {} : (parse(text) ?? text);
}

function textin(item: Json): string {
  return many(item, 'content')
    .map((part) => word(part, 'transcript') || word(part, 'text'))
    .join('');
}

function keyof(item: Json): readonly (readonly [string, string])[] {
  const id = word(item, 'id');
  if (item.type === 'function_call') {
    const input = decode(word(item, 'arguments'));
    return [[id, calling(word(item, 'call_id'), word(item, 'name'), input)]];
  }
  return item.type === 'message' ? [[id, `assistant:${textin(item)}`]] : [];
}

function callof(item: Json): readonly ModelPart[] {
  const input = decode(word(item, 'arguments'));
  return item.type === 'function_call'
    ? [{ type: 'call', id: word(item, 'call_id'), name: word(item, 'name'), input }]
    : [];
}

const reasons: Readonly<Record<string, 'length' | 'filter'>> = {
  max_output_tokens: 'length',
  content_filter: 'filter',
};

/**
 * Reads the end of an answer. Only then is it sure that the calls in it are meant.
 *
 * @param event - The `response.done` of the server.
 * @returns The calls and the end, or why there are none.
 */
export function done(event: Json): Done {
  const response = inside(event, 'response');
  const output = many(response, 'output');
  const keys = output.flatMap((item) => keyof(item));
  const about = inside(response, 'status_details');
  const cut = reasons[word(about, 'reason')];
  const whole = response.status === 'completed';
  if (!whole && (response.status !== 'incomplete' || !cut)) {
    const reason = word(about, 'reason') || word(response, 'status');
    const error = inside(about, 'error');
    return { parts: [], keys, error: trouble({ message: `No answer: ${reason}`, ...error }) };
  }
  const calls = whole ? output.flatMap((item) => callof(item)) : [];
  const usage = inside(response, 'usage');
  const finish: ModelPart = {
    type: 'finish',
    reason: cut ?? (calls.length > 0 ? 'calls' : 'stop'),
    usage: {
      input: count(usage, 'input_tokens'),
      output: count(usage, 'output_tokens'),
      cached: count(inside(usage, 'input_token_details'), 'cached_tokens'),
    },
  };
  return { parts: [...calls, finish], keys };
}

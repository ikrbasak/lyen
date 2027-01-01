import type { Json } from '#src/json';
import { errors, trouble } from '#src/openai';
import { check } from '#src/responses-check';
import { event, pieces, rawof, usual } from '#src/types';
import type { Answer, Dialect, Received, Say, Seen, Written } from '#src/types';

type Item = { readonly data: Json; readonly events: readonly Json[] };

type Desk = { readonly seen: Seen; readonly stored: boolean; readonly secret: boolean };

function join(one: Json, other: Json): Json {
  return { ...one, ...other };
}

// All events about one item: that it begins, its parts, and that it is done.
function whole(at: number, [first, last]: readonly [Json, Json], parts: readonly Json[]): Item {
  const more = { output_index: at, item_id: last.id };
  return {
    data: last,
    events: [
      { type: 'response.output_item.added', output_index: at, item: first },
      ...parts.map((part) => join(part, more)),
      { type: 'response.output_item.done', output_index: at, item: last },
    ],
  };
}

function think(text: string, at: number, { seen, stored, secret }: Desk): Item {
  const id = seen.id('rs_');
  const code = seen.id('gAAAAAB');
  const base = { id, type: 'reasoning', ...(secret && { encrypted_content: code }) };
  const summary = [{ type: 'summary_text', text }];
  const place = { summary_index: 0 };
  if (stored) {
    seen.kept.set(id, base);
  }
  if (secret) {
    seen.kept.set(code, base);
  }
  return whole(
    at,
    [
      { ...base, summary: [] },
      { ...base, summary },
    ],
    [
      { type: 'response.reasoning_summary_part.added', ...place, part: summary[0] },
      ...pieces(text).map((delta) =>
        join({ type: 'response.reasoning_summary_text.delta', delta }, place),
      ),
      { type: 'response.reasoning_summary_text.done', ...place, text },
      { type: 'response.reasoning_summary_part.done', ...place, part: summary[0] },
    ],
  );
}

function call(say: Extract<Say, { call: string }>, at: number, { seen }: Desk): Item {
  const id = seen.id('fc_');
  const text = rawof(say);
  const base = { id, type: 'function_call', call_id: say.id ?? seen.id('call_'), name: say.call };
  return whole(
    at,
    [
      { ...base, arguments: '', status: 'in_progress' },
      { ...base, arguments: text, status: 'completed' },
    ],
    [
      ...pieces(text).map((delta) => ({ type: 'response.function_call_arguments.delta', delta })),
      { type: 'response.function_call_arguments.done', arguments: text },
    ],
  );
}

type Words = {
  readonly text: string;
  readonly kind: 'output_text' | 'refusal';
  readonly after: string | undefined;
};

function message({ text, kind, after }: Words, at: number, { seen, stored }: Desk): Item {
  const id = seen.id('msg_');
  const base = { id, type: 'message', role: 'assistant' };
  const key = kind === 'refusal' ? 'refusal' : 'text';
  const place = { content_index: 0 };
  const part = { type: kind, [key]: text, ...(key === 'text' && { annotations: [] }) };
  if (stored) {
    seen.kept.set(id, { ...base, after });
  }
  return whole(
    at,
    [
      { ...base, content: [], status: 'in_progress' },
      { ...base, content: [part], status: 'completed' },
    ],
    [
      { type: 'response.content_part.added', ...place, part: { ...part, [key]: '' } },
      ...pieces(text).map((delta) => join({ type: `response.${kind}.delta`, delta }, place)),
      { type: `response.${kind}.done`, ...place, [key]: text },
      { type: 'response.content_part.done', ...place, part },
    ],
  );
}

function items(say: readonly Say[], desk: Desk): readonly Item[] {
  const all: Item[] = [];
  for (const [at, part] of say.entries()) {
    const last = all.at(-1)?.data;
    const after = last?.type === 'reasoning' ? String(last.id) : undefined;
    if ('think' in part) {
      all.push(think(part.think, at, desk));
    } else if ('call' in part) {
      all.push(call(part, at, desk));
    } else if ('text' in part) {
      all.push(message({ text: part.text, kind: 'output_text', after }, at, desk));
    } else if ('refuse' in part) {
      all.push(message({ text: part.refuse, kind: 'refusal', after }, at, desk));
    }
  }
  return all;
}

const ends = {
  length: { reason: 'max_output_tokens' },
  filter: { reason: 'content_filter' },
} as const;

function usage(from: Answer['usage']): Json {
  const { input, output, cached } = { ...usual, ...from };
  return {
    input_tokens: input,
    input_tokens_details: { cached_tokens: cached },
    output_tokens: output,
    output_tokens_details: { reasoning_tokens: 0 },
    total_tokens: input + output,
  };
}

function write(answer: Answer, { body }: Received, seen: Seen): Written {
  const { say = [], end } = answer;
  const include = JSON.stringify(body.include ?? []);
  const desk: Desk = {
    seen,
    stored: body.store !== false,
    secret: include.includes('reasoning.encrypted_content'),
  };
  const all = items(say, desk);
  const base = { id: seen.id('resp_'), object: 'response', created_at: 1_790_000_000 };
  const about = { ...base, model: body.model, error: null };
  const open = { ...about, status: 'in_progress', output: [], incomplete_details: null };
  const status = end === undefined ? 'completed' : 'incomplete';
  const done = {
    ...about,
    status,
    output: all.map(({ data }) => data),
    incomplete_details: end === undefined ? null : ends[end],
    usage: usage(answer.usage),
  };
  const events: readonly Json[] = [
    { type: 'response.created', response: open },
    { type: 'response.in_progress', response: open },
    ...all.flatMap((item) => item.events),
    { type: `response.${status}`, response: done },
  ];
  const lines = events.map((data, at) => event({ ...data, sequence_number: at }));
  return { body: lines.slice(0, -1), close: lines.slice(-1) };
}

/** The Responses API of OpenAI. */
export const responses: Dialect = {
  ...errors,
  fits: (path) => path === '/v1/responses',
  check,
  write,
  late: (why) => {
    const { error } = trouble(why);
    // A request that is too long fails the response, and the rest are errors of the stream.
    const { code, message: text } = error;
    return why === 'full'
      ? event({
          type: 'response.failed',
          sequence_number: 99,
          response: {
            id: 'resp_failed',
            status: 'failed',
            error: { code, message: text },
            output: [],
          },
        })
      : event({ type: 'error', code, message: text, param: null, sequence_number: 99 });
  },
};

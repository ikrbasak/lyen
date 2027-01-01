import { check } from '#src/chat-check';
import type { Json } from '#src/json';
import { errors, trouble } from '#src/openai';
import { line, pieces, rawof, usual } from '#src/types';
import type { Answer, Dialect, Received, Say, Seen, Written } from '#src/types';

type Call = Extract<Say, { call: string }>;

// The first piece of a call has its name, and the others only its place.
function call(say: Call, index: number, seen: Seen): readonly Json[] {
  const id = say.id ?? seen.id('call_');
  const first = { index, id, type: 'function', function: { name: say.call, arguments: '' } };
  return [first, ...pieces(rawof(say)).map((text) => ({ index, function: { arguments: text } }))];
}

function deltas(say: readonly Say[], seen: Seen): readonly Json[] {
  let calls = 0;
  return say.flatMap((part): readonly Json[] => {
    if ('text' in part) {
      return pieces(part.text).map((content) => ({ content }));
    }
    if ('think' in part) {
      return pieces(part.think).map((text) => ({ reasoning_content: text }));
    }
    if ('refuse' in part) {
      return pieces(part.refuse).map((refusal) => ({ refusal }));
    }
    if ('call' in part) {
      calls += 1;
      return call(part, calls - 1, seen).map((item) => ({ tool_calls: [item] }));
    }
    return [];
  });
}

const ends = { length: 'length', filter: 'content_filter' } as const;

function usage(from: Answer['usage']): Json {
  const { input, output, cached } = { ...usual, ...from };
  return {
    prompt_tokens: input,
    completion_tokens: output,
    total_tokens: input + output,
    prompt_tokens_details: { cached_tokens: cached },
    completion_tokens_details: { reasoning_tokens: 0 },
  };
}

function write({ say = [], end, usage: used }: Answer, { body }: Received, seen: Seen): Written {
  const base = {
    id: seen.id('chatcmpl-'),
    object: 'chat.completion.chunk',
    created: 1_790_000_000,
    model: body.model,
  };
  const reason = say.some((part) => 'call' in part) ? 'tool_calls' : 'stop';
  const more = JSON.stringify(body.stream_options ?? {}).includes('"include_usage":true');
  function chunk(delta: Json, last: string | null = null): string {
    return line({ ...base, choices: [{ index: 0, delta, finish_reason: last }] });
  }
  return {
    body: [
      chunk({ role: 'assistant', content: '' }),
      ...deltas(say, seen).map((delta) => chunk(delta)),
    ],
    close: [
      chunk({}, end === undefined ? reason : ends[end]),
      ...(more ? [line({ ...base, choices: [], usage: usage(used) })] : []),
      'data: [DONE]\n\n',
    ],
  };
}

const full = {
  message:
    "This model's maximum context length is 128000 tokens. However, your messages resulted in 130000 tokens. Please reduce the length of the messages.",
  type: 'invalid_request_error',
  param: 'messages',
  code: 'context_length_exceeded',
} as const;

/** Chat Completions, the way gateways and local servers copy it from OpenAI. */
export const chat: Dialect = {
  ...errors,
  fits: (path) => path === '/v1/chat/completions',
  check,
  write,
  fail: (why) => (why === 'full' ? { status: 400, body: { error: full } } : errors.fail(why)),
  late: (why) => line({ error: why === 'full' ? full : trouble(why).error }),
};

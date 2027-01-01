import { check } from '#src/anthropic-check';
import type { Json } from '#src/json';
import { event, pieces, rawof, usual } from '#src/types';
import type { Answer, Dialect, Received, Say, Seen, Trouble, Written } from '#src/types';

type Block = { readonly open: Json; readonly deltas: readonly Json[]; readonly mark?: string };

function block(say: Say, seen: Seen, after: string | undefined): Block {
  if ('think' in say) {
    const signature = seen.id('EqQB');
    seen.kept.set(signature, { thinking: say.think });
    return {
      open: { type: 'thinking', thinking: '', signature: '' },
      deltas: [
        ...pieces(say.think).map((thinking) => ({ type: 'thinking_delta', thinking })),
        { type: 'signature_delta', signature },
      ],
      mark: signature,
    };
  }
  if ('secret' in say) {
    const data = seen.id(`Emw${say.secret}`);
    seen.kept.set(data, {});
    return { open: { type: 'redacted_thinking', data }, deltas: [], mark: data };
  }
  if ('call' in say) {
    const id = say.id ?? seen.id('toolu_');
    seen.kept.set(id, { after });
    return {
      open: { type: 'tool_use', id, name: say.call, input: {} },
      deltas: ['', ...pieces(rawof(say))].map((text) => ({
        type: 'input_json_delta',
        partial_json: text,
      })),
    };
  }
  const text = 'text' in say ? say.text : say.refuse;
  return {
    open: { type: 'text', text: '' },
    deltas: pieces(text).map((part) => ({ type: 'text_delta', text: part })),
  };
}

function blocks(say: readonly Say[], seen: Seen): readonly Block[] {
  const all: Block[] = [];
  for (const part of say) {
    all.push(block(part, seen, all.findLast(({ mark }) => mark !== undefined)?.mark));
  }
  return all;
}

function whole({ open, deltas }: Block, index: number): readonly Json[] {
  const middle = deltas.map((delta) => ({ type: 'content_block_delta', index, delta }));
  return [
    { type: 'content_block_start', index, content_block: open },
    ...middle,
    { type: 'content_block_stop', index },
  ];
}

function reason({ say = [], end }: Answer): string {
  if (end === 'length') {
    return 'max_tokens';
  }
  if (end === 'filter' || say.some((part) => 'refuse' in part)) {
    return 'refusal';
  }
  return say.some((part) => 'call' in part) ? 'tool_use' : 'end_turn';
}

function write(answer: Answer, { body }: Received, seen: Seen): Written {
  const { input, output, cached, written } = { ...usual, ...answer.usage };
  const usage = {
    // What was cached is not part of it, unlike elsewhere.
    input_tokens: input - cached - written,
    cache_read_input_tokens: cached,
    cache_creation_input_tokens: written,
  };
  const message = {
    id: seen.id('msg_'),
    type: 'message',
    role: 'assistant',
    model: body.model,
    content: [],
    stop_reason: null,
    stop_sequence: null,
    usage: { ...usage, output_tokens: 1 },
  };
  const parts = blocks(answer.say ?? [], seen).flatMap((from, index) => whole(from, index));
  const events = [{ type: 'message_start', message }, { type: 'ping' }, ...parts];
  const close = [
    {
      type: 'message_delta',
      delta: { stop_reason: reason(answer), stop_sequence: null },
      usage: { output_tokens: output },
    },
    { type: 'message_stop' },
  ];
  return { body: events.map((data) => event(data)), close: close.map((data) => event(data)) };
}

type Told = { readonly status: number; readonly type: string; readonly message: string };

const troubles: Readonly<Record<Trouble, Told>> = {
  busy: {
    status: 429,
    type: 'rate_limit_error',
    message:
      "This request would exceed your organization's rate limit of 50,000 input tokens per minute.",
  },
  broken: { status: 500, type: 'api_error', message: 'Internal server error' },
  overloaded: { status: 529, type: 'overloaded_error', message: 'Overloaded' },
  full: {
    status: 400,
    type: 'invalid_request_error',
    message: 'prompt is too long: 208310 tokens > 200000 maximum',
  },
  key: { status: 401, type: 'authentication_error', message: 'invalid x-api-key' },
};

function told(type: string, message: string): Json {
  return { type: 'error', error: { type, message } };
}

/** The Messages API of Anthropic. */
export const anthropic: Dialect = {
  fits: (path) => path === '/v1/messages',
  check,
  write,
  refuse: ({ status, message }) => ({
    status,
    body: told(
      status === troubles.key.status ? 'authentication_error' : 'invalid_request_error',
      message,
    ),
  }),
  fail: (why) => {
    const { status, type, message } = troubles[why];
    return { status, body: { ...told(type, message), request_id: 'req_1' } };
  },
  late: (why) => event(told(troubles[why].type, troubles[why].message)),
};

import { check } from '#src/google-check';
import { isjson, parse } from '#src/json';
import type { Json } from '#src/json';
import { line, pieces, rawof, usual } from '#src/types';
import type { Answer, Dialect, Received, Say, Seen, Trouble, Written } from '#src/types';

type Call = Extract<Say, { call: string }>;

function mark(seen: Seen): Json {
  const thoughtSignature = seen.id('CiQB');
  seen.kept.set(thoughtSignature, {});
  return { thoughtSignature };
}

// Only the first of several calls has a signature.
function call(say: Call, first: boolean, seen: Seen): Json {
  const args = parse(rawof(say));
  const id = say.id ?? seen.id('fn');
  return { functionCall: { id, name: say.call, args }, ...(first && mark(seen)) };
}

function parts(say: readonly Say[], seen: Seen): readonly Json[] {
  const calls = say.filter((part) => 'call' in part);
  const all = say.flatMap((part): readonly Json[] => {
    if ('think' in part) {
      return pieces(part.think).map((text) => ({ text, thought: true }));
    }
    if ('call' in part) {
      return [call(part, part === calls[0], seen)];
    }
    if ('text' in part) {
      return pieces(part.text).map((text) => ({ text }));
    }
    return [];
  });
  // Without a call, the signature comes at the end in a part without text.
  const alone = calls.length === 0 && say.some((part) => 'think' in part);
  return alone ? [...all, { text: '', ...mark(seen) }] : all;
}

function reason(say: readonly Say[], end: Answer['end']): string {
  if (say.some((part) => 'call' in part && !isjson(parse(rawof(part))))) {
    return 'MALFORMED_FUNCTION_CALL';
  }
  if (end === 'length') {
    return 'MAX_TOKENS';
  }
  return end === 'filter' || say.some((part) => 'refuse' in part) ? 'SAFETY' : 'STOP';
}

function usage(from: Answer['usage']): Json {
  const { input, output, cached } = { ...usual, ...from };
  return {
    promptTokenCount: input,
    candidatesTokenCount: output,
    totalTokenCount: input + output,
    ...(cached > 0 && { cachedContentTokenCount: cached }),
  };
}

function write({ say = [], end, usage: used }: Answer, _req: Received, seen: Seen): Written {
  const responseId = seen.id('r');
  const finishReason = reason(say, end);
  const broken = finishReason === 'MALFORMED_FUNCTION_CALL';
  // A call that Google cannot read itself is not passed on.
  const sent = broken ? say.filter((part) => !('call' in part)) : say;
  const events = parts(sent, seen).map((part) => ({
    candidates: [{ content: { role: 'model', parts: [part] }, index: 0 }],
    responseId,
  }));
  const last = {
    candidates: [{ content: { role: 'model', parts: [{ text: '' }] }, finishReason, index: 0 }],
    usageMetadata: usage(used),
    responseId,
  };
  return { body: events.map((data) => line(data)), close: [line(last)] };
}

type Told = { readonly code: number; readonly status: string; readonly message: string };

const troubles: Readonly<Record<Trouble, Told>> = {
  busy: {
    code: 429,
    status: 'RESOURCE_EXHAUSTED',
    message: 'You exceeded your current quota, please check your plan and billing details.',
  },
  broken: { code: 500, status: 'INTERNAL', message: 'An internal error has occurred.' },
  overloaded: {
    code: 503,
    status: 'UNAVAILABLE',
    message: 'The model is overloaded. Please try again later.',
  },
  full: {
    code: 400,
    status: 'INVALID_ARGUMENT',
    message:
      'The input token count (1200000) exceeds the maximum number of tokens allowed (1048576).',
  },
  key: {
    code: 400,
    status: 'INVALID_ARGUMENT',
    message: 'API key not valid. Please pass a valid API key.',
  },
};

/** `streamGenerateContent` of the Gemini API. */
export const google: Dialect = {
  fits: (path) => /^\/v1beta\/models\/[\w.-]+:streamGenerateContent\?alt=sse$/u.test(path),
  check,
  write,
  refuse: ({ status, message }) => ({
    status,
    body: { error: { code: status, message, status: 'INVALID_ARGUMENT' } },
  }),
  fail: (why) => ({ status: troubles[why].code, body: { error: troubles[why] } }),
  late: (why) => line({ error: troubles[why] }),
};

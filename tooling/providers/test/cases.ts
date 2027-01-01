import type { Api, Json } from '#src/index';
import {
  anthropic,
  calls,
  chat,
  claude,
  gemini,
  google,
  hello,
  openai,
  responses,
  tools,
} from '#test/requests';

export const paths: Readonly<Record<Api, string>> = {
  openai: '/v1/responses',
  compatible: '/v1/chat/completions',
  anthropic: '/v1/messages',
  google: '/v1beta/models/gemini-3.8-flash:streamGenerateContent?alt=sse',
};

export const headers: Readonly<Record<Api, Readonly<Record<string, string>>>> = {
  openai,
  compatible: openai,
  anthropic: claude,
  google: gemini,
};

type Case = readonly [name: string, api: Api, body: Json, message: RegExp];

const asked = { role: 'user', parts: [{ text: 'Hello' }] };
const answer = { type: 'tool_result', tool_use_id: 'c1', content: 'x' };
const open = { type: 'object', properties: { city: { type: 'string' } } };
const optional = { ...open, additionalProperties: false };
const format = { type: 'json_schema', name: 'answer', schema: open, strict: true };
const fncall = { functionCall: { name: 'look', args: {} } };
const fnresult = { functionResponse: { name: 'look', response: {} } };

export const wrong: readonly Case[] = [
  ['an unknown field', 'openai', responses([hello], { seed: 1 }), /Unknown parameter/u],
  ['no input', 'openai', responses([]), /Missing required/u],
  ['a call without its result', 'openai', responses([hello, calls.responses]), /No tool output/u],
  [
    'a result without its call',
    'openai',
    responses([hello, { type: 'function_call_output', call_id: 'c1', output: '' }]),
    /No tool call found/u,
  ],
  [
    'an item that it never sent',
    'openai',
    responses([hello, { type: 'item_reference', id: 'rs_1' }]),
    /not found/u,
  ],
  [
    'thoughts that it never sent',
    'openai',
    responses([{ type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'x' }, hello]),
    /could not be verified/u,
  ],
  [
    'an open object in strict mode',
    'openai',
    responses([hello], { text: { format } }),
    /additionalProperties/u,
  ],
  [
    'an optional field in strict mode',
    'openai',
    responses([hello], { text: { format: { ...format, schema: optional } } }),
    /required/u,
  ],
  [
    'JSON without the word',
    'compatible',
    chat([hello], { response_format: { type: 'json_object' } }),
    /must contain the word 'json'/u,
  ],
  [
    'a call without its result',
    'compatible',
    chat([hello, calls.chat, hello]),
    /must be followed/u,
  ],
  [
    'a result without its call',
    'compatible',
    chat([hello, { role: 'tool', tool_call_id: 'c1', content: 'x' }]),
    /must be a response/u,
  ],
  ['an empty list of tools', 'compatible', chat([hello], { tools: [] }), /empty array/u],
  ['a tool twice', 'compatible', chat([hello], { tools: [...tools.chat, ...tools.chat] }), /Dup/u],
  ['a choice without tools', 'compatible', chat([hello], { tool_choice: 'auto' }), /only allowed/u],
  ['an unknown field', 'anthropic', anthropic([hello], { seed: 1 }), /seed/u],
  [
    'no limit of tokens',
    'anthropic',
    { model: 'claude-sonnet-4-5', stream: true, messages: [hello] },
    /max_tokens/u,
  ],
  [
    'the model as the last to speak',
    'anthropic',
    anthropic([hello, { role: 'assistant', content: 'Hi' }]),
    /prefill/u,
  ],
  ['empty text', 'anthropic', anthropic([{ role: 'user', content: '' }]), /non-empty/u],
  [
    'a call without its result',
    'anthropic',
    anthropic([hello, calls.anthropic, hello]),
    /without `tool_result`/u,
  ],
  [
    'a result without its call',
    'anthropic',
    anthropic([{ role: 'user', content: [answer] }]),
    /unexpected `tool_use_id`/u,
  ],
  [
    'text before a result',
    'anthropic',
    anthropic([
      hello,
      calls.anthropic,
      { role: 'user', content: [{ type: 'text', text: 'x' }, answer] },
    ]),
    /must come first/u,
  ],
  [
    'thoughts that it never sent',
    'anthropic',
    anthropic([
      hello,
      { role: 'assistant', content: [{ type: 'thinking', thinking: 'x', signature: 'y' }] },
      hello,
    ]),
    /Invalid `signature`/u,
  ],
  ['an unknown field', 'google', google([asked], { seed: 1 }), /seed/u],
  ['an empty turn', 'google', google([{ role: 'user', parts: [] }]), /must not be empty/u],
  [
    'a call without its signature',
    'google',
    google([asked, { role: 'model', parts: [fncall] }, { role: 'user', parts: [fnresult] }]),
    /missing a thought_signature/u,
  ],
  [
    'a call without its result',
    'google',
    google([asked, { role: 'model', parts: [fncall] }, asked]),
    /number of function response parts/u,
  ],
  [
    'arguments that are no object',
    'google',
    google([
      asked,
      { role: 'model', parts: [{ functionCall: { name: 'look', args: '{' } }] },
      { role: 'user', parts: [fnresult] },
    ]),
    /Struct/u,
  ],
];

export const right: readonly (readonly [Api, Json])[] = [
  [
    'openai',
    responses(
      [hello, calls.responses, { type: 'function_call_output', call_id: 'c1', output: 'x' }],
      { tools: tools.responses },
    ),
  ],
  [
    'compatible',
    chat([hello, calls.chat, { role: 'tool', tool_call_id: 'c1', content: 'x' }], {
      tools: tools.chat,
    }),
  ],
  [
    'anthropic',
    anthropic([hello, calls.anthropic, { role: 'user', content: [answer] }], {
      tools: tools.anthropic,
    }),
  ],
  ['google', google([asked], { tools: tools.google })],
];

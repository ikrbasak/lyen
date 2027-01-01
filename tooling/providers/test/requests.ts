import type { Json } from '#src/json';

// The smallest request that each API takes, and how to write a talk with a tool.

type Heads = Readonly<Record<string, string>>;

type Api = 'responses' | 'chat' | 'anthropic' | 'google';

const parameters = { type: 'object', properties: {} };

export const openai: Heads = {
  authorization: 'Bearer test',
  'content-type': 'application/json',
};

export const claude: Heads = {
  'x-api-key': 'test',
  'anthropic-version': '2023-06-01',
  'content-type': 'application/json',
};

export const gemini: Heads = { 'x-goog-api-key': 'test', 'content-type': 'application/json' };

export function responses(input: readonly Json[], more: Json = {}): Json {
  return { model: 'gpt-5', stream: true, input, ...more };
}

export function chat(messages: readonly Json[], more: Json = {}): Json {
  return { model: 'some', stream: true, messages, ...more };
}

export function anthropic(messages: readonly Json[], more: Json = {}): Json {
  return { model: 'claude-sonnet-4-5', max_tokens: 100, stream: true, messages, ...more };
}

export function google(contents: readonly Json[], more: Json = {}): Json {
  return { contents, ...more };
}

export const hello: Json = { role: 'user', content: 'Hello' };

export const tools: Readonly<Record<Api, readonly Json[]>> = {
  responses: [{ type: 'function', name: 'look', parameters }],
  chat: [{ type: 'function', function: { name: 'look', parameters } }],
  anthropic: [{ name: 'look', input_schema: parameters }],
  google: [{ functionDeclarations: [{ name: 'look', parametersJsonSchema: parameters }] }],
};

export const calls: Readonly<Record<Exclude<Api, 'google'>, Json>> = {
  responses: { type: 'function_call', call_id: 'c1', name: 'look', arguments: '{}' },
  chat: {
    role: 'assistant',
    tool_calls: [{ id: 'c1', type: 'function', function: { name: 'look', arguments: '{}' } }],
  },
  anthropic: {
    role: 'assistant',
    content: [{ type: 'tool_use', id: 'c1', name: 'look', input: {} }],
  },
};

import { items, known, need, record, words } from '#src/json';
import type { Json, RefusedError } from '#src/json';
import { problem } from '#src/schema';
import type { Dialect, Received, Reply, Trouble } from '#src/types';

// What the two APIs of OpenAI have in common.

type Told = { readonly status: number; readonly error: Json };

const troubles: Readonly<Record<Trouble, Told>> = {
  busy: {
    status: 429,
    error: {
      message: 'Rate limit reached for requests. Please try again in 1s.',
      type: 'requests',
      param: null,
      code: 'rate_limit_exceeded',
    },
  },
  broken: {
    status: 500,
    error: {
      message: 'The server had an error while processing your request. Sorry about that!',
      type: 'server_error',
      param: null,
      code: null,
    },
  },
  overloaded: {
    status: 503,
    error: {
      message: 'The engine is currently overloaded, please try again later',
      type: 'service_unavailable_error',
      param: null,
      code: 'server_is_overloaded',
    },
  },
  full: {
    status: 400,
    error: {
      message:
        'Your input exceeds the context window of this model. Please adjust your input and try again.',
      type: 'invalid_request_error',
      param: 'input',
      code: 'context_length_exceeded',
    },
  },
  key: {
    status: 401,
    error: {
      message: 'Incorrect API key provided: wrong.',
      type: 'invalid_request_error',
      param: null,
      code: 'invalid_api_key',
    },
  },
};

export function trouble(why: Trouble): Told {
  return troubles[why];
}

export function fail(why: Trouble): Reply {
  const { status, error } = trouble(why);
  return { status, body: { error } };
}

export function refuse({ message, status, at, code }: RefusedError): Reply {
  const error = { message, type: 'invalid_request_error', param: at ?? null, code: code ?? null };
  return { status, body: { error } };
}

export function signed({ headers }: Received): void {
  need(
    /^Bearer .+/u.test(String(headers.authorization)),
    "You didn't provide an API key. You need to provide your API key in an Authorization header using Bearer auth (i.e. Authorization: Bearer YOUR_KEY).",
    { status: 401 },
  );
  need(
    String(headers['content-type']).startsWith('application/json'),
    'Unsupported content type. This API method only accepts application/json requests.',
  );
}

const longest = 64;

export function named(value: unknown, at: string): string {
  const name = words(value, at);
  need(
    /^[a-zA-Z0-9_-]+$/u.test(name),
    `Invalid '${at}': string does not match pattern. Expected a string that matches the pattern '^[a-zA-Z0-9_-]+$'.`,
    { at },
  );
  need(name.length <= longest, `Invalid '${at}': string too long.`, { at });
  return name;
}

// Checks what describes a function, and returns its name.
export function declared(tool: Json, at: string): string {
  known(tool, ['type', 'name', 'description', 'parameters', 'strict'], at);
  const name = named(tool.name, `${at}name`);
  const schema = record(tool.parameters, `${at}parameters`);
  need(
    schema.type === 'object',
    `Invalid schema for function '${name}': schema must be a JSON Schema of 'type: "object"', got 'type: "${String(schema.type)}"'.`,
    { at: `${at}parameters`, code: 'invalid_function_parameters' },
  );
  const wrong = tool.strict === true ? problem(schema, { every: true }) : undefined;
  need(wrong === undefined, `Invalid schema for function '${name}': ${wrong}`, {
    code: 'invalid_function_parameters',
  });
  return name;
}

export function chosen(choice: unknown, name: unknown, names: readonly string[]): void {
  if (choice === undefined) {
    return;
  }
  need(names.length > 0, "'tool_choice' is only allowed when 'tools' are specified.", {
    at: 'tool_choice',
  });
  need(
    typeof choice === 'string'
      ? ['auto', 'none', 'required'].includes(choice)
      : names.includes(String(name)),
    `Invalid value for 'tool_choice': ${JSON.stringify(choice)}.`,
    { at: 'tool_choice' },
  );
}

type Format = { readonly at: string; readonly said: unknown };

// Checks the shape of the answer that was asked for.
export function shaped(from: Json, format: Json, { at, said }: Format): void {
  if (from.type === 'json_object') {
    need(
      /json/iu.test(JSON.stringify(said)),
      `'${at.split('.')[0]}' must contain the word 'json' in some form, to use '${at}' of type 'json_object'.`,
      { at },
    );
  }
  if (from.type !== 'json_schema') {
    return;
  }
  const name = named(format.name, `${at}.name`);
  const schema = record(format.schema, `${at}.schema`);
  need(
    schema.type === 'object',
    `Invalid schema for ${at} '${name}': schema must be a JSON Schema of 'type: "object"', got 'type: "${String(schema.type)}"'.`,
    { at: `${at}.schema` },
  );
  const wrong = format.strict === true ? problem(schema, { every: true }) : undefined;
  need(wrong === undefined, `Invalid schema for ${at} '${name}': ${wrong}`, {
    at: `${at}.schema`,
    code: 'invalid_json_schema',
  });
}

export function unique(names: readonly string[]): void {
  need(new Set(names).size === names.length, 'Duplicate function name in tools.', { at: 'tools' });
}

export function listed(value: unknown): readonly unknown[] {
  if (value === undefined) {
    return [];
  }
  const all = items(value, 'tools');
  need(all.length > 0, "Invalid 'tools': empty array. Expected an array with minimum length 1.", {
    at: 'tools',
  });
  return all;
}

export const errors: Pick<Dialect, 'fail' | 'refuse'> = { fail, refuse };

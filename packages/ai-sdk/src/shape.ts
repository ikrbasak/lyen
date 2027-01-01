import type {
  JSONSchema7,
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Message,
  SharedV4ProviderOptions,
} from '@ai-sdk/provider';

type Json = Readonly<Record<string, unknown>>;

// Core only makes objects that follow JSON Schema, draft 7.
function isschema(value: unknown): value is Json & JSONSchema7 {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function schema(value: unknown): JSONSchema7 {
  return isschema(value) ? value : {};
}

const maps = new Set(['properties', 'definitions', '$defs']);
const lists = new Set(['anyOf', 'oneOf']);

// Calls a function for each schema that is part of another.
function change(from: Json, each: (part: unknown) => unknown): Json {
  return Object.fromEntries(
    Object.entries(from).map(([key, value]) => {
      if (maps.has(key) && isschema(value)) {
        const named = Object.entries(value).map(([name, part]) => [name, each(part)]);
        return [key, Object.fromEntries(named)];
      }
      if (lists.has(key) && Array.isArray(value)) {
        return [key, value.map((part: unknown) => each(part))];
      }
      return [key, key === 'items' ? each(value) : value];
    }),
  );
}

// Says that an object has no other properties. Models may not add any, and OpenAI wants to read it.
// The parts of `allOf` stay open, because nothing could fit all of them otherwise.
function close(from: unknown): unknown {
  if (!isschema(from)) {
    return from;
  }
  const res = change(from, close);
  return isschema(res.properties) && res.additionalProperties === undefined
    ? { ...res, additionalProperties: false }
    : res;
}

// What the strict mode of OpenAI does not take.
const loose = [
  'allOf',
  'oneOf',
  'not',
  'if',
  'then',
  'else',
  'default',
  'dependentRequired',
  'dependentSchemas',
  'patternProperties',
  'propertyNames',
] as const;

// It wants to know what each part is, so a part that can be anything does not fit either.
const kinds = ['type', 'anyOf', '$ref'] as const;

function isstrict(from: unknown): boolean {
  if (!isschema(from) || loose.some((key) => key in from) || !kinds.some((key) => key in from)) {
    return false;
  }
  const { properties = {}, required = [], type } = from;
  const all = Object.keys(properties).every((name) => required.includes(name));
  const closed = type !== 'object' || from.additionalProperties === false;
  const parts: unknown[] = [];
  change(from, (part) => parts.push(part));
  return all && closed && parts.every((part) => isstrict(part));
}

function told(format: JSONSchema7): string {
  return `Answer only with JSON that fits this JSON Schema: ${JSON.stringify(format)}`;
}

// Some servers take only one system message, and only as the first.
function instruct(
  prompt: readonly LanguageModelV4Message[],
  text: string,
): LanguageModelV4Message[] {
  const [first, ...rest] = prompt;
  return first?.role === 'system'
    ? [{ ...first, content: `${first.content}\n\n${text}` }, ...rest]
    : [{ role: 'system', content: text }, ...prompt];
}

// The names under which the packages for OpenAI and its copies read their options.
function relaxed(extra: SharedV4ProviderOptions): SharedV4ProviderOptions {
  const names = ['openai', 'openaiCompatible', ...('azure' in extra ? ['azure'] : [])];
  const more = new Map(names.map((name) => [name, { strictJsonSchema: false, ...extra[name] }]));
  return { ...extra, ...Object.fromEntries(more) };
}

// Whether a provider only gets told to write JSON, but not which.
function isblind(source: LanguageModelV4): boolean {
  return 'supportsStructuredOutputs' in source && source.supportsStructuredOutputs === false;
}

/**
 * Asks for an answer of a certain shape, in the way that a provider can take.
 *
 * @param source - The model.
 * @param opts - The rest of the request.
 * @param format - The JSON Schema of the answer.
 * @returns The request with the shape.
 */
export function shaped(
  source: LanguageModelV4,
  opts: LanguageModelV4CallOptions,
  format: Json,
): LanguageModelV4CallOptions {
  const closed = schema(close(format));
  const { providerOptions: extra = {} } = opts;
  return {
    ...opts,
    ...(isblind(source) && { prompt: instruct(opts.prompt, told(closed)) }),
    ...(!isstrict(closed) && { providerOptions: relaxed(extra) }),
    responseFormat: { type: 'json', schema: closed },
  };
}

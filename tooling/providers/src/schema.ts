import { isjson } from '#src/json';
import type { Json } from '#src/json';

const unsupported = [
  'allOf',
  'oneOf',
  'not',
  'if',
  'then',
  'else',
  'dependentRequired',
  'dependentSchemas',
  'propertyNames',
];

type Rules = {
  /** Whether each property has to be required. */
  readonly every: boolean;
};

function nested(schema: Json, path: string): readonly (readonly [unknown, string])[] {
  const { properties, items: item, anyOf, definitions, $defs } = schema;
  const named = [properties, definitions, $defs].flatMap((part) =>
    isjson(part) ? Object.entries(part) : [],
  );
  return [
    ...named.map(([key, value]) => [value, `${path}'${key}', `] as const),
    ...(item === undefined ? [] : [[item, `${path}'items', `] as const]),
    ...(Array.isArray(anyOf)
      ? anyOf.map((value: unknown, at) => [value, `${path}'anyOf', '${at}', `] as const)
      : []),
  ];
}

function closed(schema: Json, { every }: Rules): string | undefined {
  if (schema.additionalProperties !== false) {
    return "'additionalProperties' is required to be supplied and to be false.";
  }
  const names = isjson(schema.properties) ? Object.keys(schema.properties) : [];
  const required = Array.isArray(schema.required) ? new Set<unknown>(schema.required) : new Set();
  const missing = names.find((name) => !required.has(name));
  return every && missing !== undefined
    ? `'required' is required to be supplied and to be an array including every key in properties. Missing '${missing}'.`
    : undefined;
}

// What is wrong with a schema that a provider has to enforce, if anything.
export function problem(value: unknown, rules: Rules, path = ''): string | undefined {
  if (!isjson(value)) {
    return `In context=(${path}), schema must be an object.`;
  }
  const word = rules.every ? unsupported.find((key) => key in value) : undefined;
  if (word !== undefined) {
    return `In context=(${path}), '${word}' is not permitted.`;
  }
  if (rules.every && !['type', 'anyOf', '$ref'].some((key) => key in value)) {
    return `In context=(${path}), schema must have a 'type' key.`;
  }
  const open =
    value.type === 'object' || value.properties !== undefined ? closed(value, rules) : undefined;
  if (open !== undefined) {
    return `In context=(${path}), ${open}`;
  }
  for (const [part, at] of nested(value, path)) {
    const inner = problem(part, rules, at);
    if (inner !== undefined) {
      return inner;
    }
  }
  return undefined;
}

import type { Schema } from '@lyen/core';

/** A new entry. */
export type Adding = { readonly title: string; readonly text: string };

/** A change of an entry that was read. */
export type Changing = Adding & { readonly id: string; readonly version: number };

// Written by hand, because this package does not depend on a validator.
const kinds = {
  query: { type: 'string', description: 'What you want to know' },
  id: { type: 'string', description: 'The id of the entry' },
  version: { type: 'integer', description: 'The version you read' },
  title: { type: 'string', description: 'What it is about, in a few words' },
  text: { type: 'string', description: 'All that is worth knowing' },
} as const;

function build<TInput>(
  names: readonly (keyof typeof kinds)[],
  read: (value: object) => TInput | undefined,
): Schema<TInput> {
  function shape(): Record<string, unknown> {
    return {
      type: 'object',
      properties: Object.fromEntries(names.map((name) => [name, kinds[name]])),
      required: names,
      additionalProperties: false,
    };
  }
  const expected = names.map((name) => `\`${name}\` as ${kinds[name].type}`).join(', ');
  const res: Schema<TInput> = {
    '~standard': {
      version: 1,
      vendor: 'lyen',
      validate: (value) => {
        const input = typeof value === 'object' && value !== null ? read(value) : undefined;
        return input === undefined
          ? { issues: [{ message: `Expected ${expected}` }] }
          : { value: input };
      },
      jsonSchema: { input: shape, output: shape },
    },
  };
  return res;
}

function texts(value: object): Adding | undefined {
  return 'title' in value &&
    typeof value.title === 'string' &&
    'text' in value &&
    typeof value.text === 'string'
    ? { title: value.title, text: value.text }
    : undefined;
}

export const finding: Schema<{ readonly query: string }> = build(['query'], (value) =>
  'query' in value && typeof value.query === 'string' ? { query: value.query } : undefined,
);

export const reading: Schema<{ readonly id: string }> = build(['id'], (value) =>
  'id' in value && typeof value.id === 'string' ? { id: value.id } : undefined,
);

export const adding: Schema<Adding> = build(['title', 'text'], (value) => texts(value));

export const changing: Schema<Changing> = build(['id', 'version', 'title', 'text'], (value) => {
  const entry = texts(value);
  return entry &&
    'id' in value &&
    typeof value.id === 'string' &&
    'version' in value &&
    typeof value.version === 'number'
    ? { id: value.id, version: value.version, ...entry }
    : undefined;
});

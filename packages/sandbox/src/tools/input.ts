import type { Schema } from '@lyen/core';

/** A program that an agent wants to run. */
export type Command = { readonly program: string; readonly args: readonly string[] };

/** Where in a file an agent wants to read. */
export type Reading = { readonly path: string; readonly line: number; readonly column: number };

/** A file that an agent wants to write. */
export type Writing = { readonly path: string; readonly text: string };

/** A text that an agent wants to replace in a file. */
export type Editing = {
  readonly path: string;
  readonly old: string;
  readonly new: string;
  /** Whether to replace it wherever it is. Otherwise it must be there exactly once. */
  readonly all: boolean;
};

/** The folder an agent wants to see. */
export type Looking = { readonly path: string; readonly deep: boolean };

/** What an agent wants to find. */
export type Seeking = {
  readonly text: string | undefined;
  readonly name: string | undefined;
  readonly path: string;
  readonly regex: boolean;
};

/** Input of which some fields can be left out. A tool gets all of them. */
export type Loose<TInput, TKey extends keyof TInput> = Omit<TInput, TKey> &
  Partial<Pick<TInput, TKey>>;

const text = { type: 'string' } as const;
const flag = { type: 'boolean' } as const;
const count = { type: 'integer', minimum: 1 } as const;

type Field = {
  readonly type: string;
  readonly minimum?: number;
  readonly items?: { readonly type: string };
  readonly description: string;
  readonly optional?: boolean;
};

const file: Field = { ...text, description: 'The path of the file, from the work folder on' };
const folder: Field = {
  ...text,
  description: 'The folder, from the work folder on. The work folder itself by default',
  optional: true,
};

function fits({ type, minimum = -Infinity }: Field, value: unknown): boolean {
  switch (type) {
    case 'array': {
      return Array.isArray(value) && value.every((item) => typeof item === 'string');
    }
    case 'integer': {
      return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum;
    }
    default: {
      return typeof value === type;
    }
  }
}

/** Input whose fields have been checked. */
type Checked = {
  readonly text: (name: string) => string | undefined;
  readonly count: (name: string) => number;
  readonly flag: (name: string) => boolean;
  readonly list: (name: string) => readonly string[];
};

function checked(values: ReadonlyMap<string, unknown>): Checked {
  const res: Checked = {
    text: (name) => {
      const value = values.get(name);
      return typeof value === 'string' ? value : undefined;
    },
    count: (name) => {
      const value = values.get(name);
      return typeof value === 'number' ? value : 1;
    },
    flag: (name) => values.get(name) === true,
    list: (name) => {
      const value = values.get(name);
      return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
    },
  };
  return res;
}

// Written by hand, because this package does not depend on a validator.
function build<TInput, TOutput>(
  fields: Readonly<Record<string, Field>>,
  read: (input: Checked) => TOutput,
): Schema<TInput, TOutput> {
  const names = Object.keys(fields);
  function shape(): Record<string, unknown> {
    return {
      type: 'object',
      properties: Object.fromEntries(
        Object.entries(fields).map(([name, { type, minimum, items, description }]) => [
          name,
          { type, ...(minimum !== undefined && { minimum }), ...(items && { items }), description },
        ]),
      ),
      required: names.filter((name) => fields[name]?.optional !== true),
      additionalProperties: false,
    };
  }
  const res: Schema<TInput, TOutput> = {
    '~standard': {
      version: 1,
      vendor: 'lyen',
      validate: (value) => {
        if (typeof value !== 'object' || Array.isArray(value)) {
          return { issues: [{ message: 'Expected an object' }] };
        }
        // Some models write null for what they leave out.
        const values = new Map(
          Object.entries(value ?? {}).filter(([, item]) => (item ?? undefined) !== undefined),
        );
        const wrong = Object.entries(fields).filter(([name, field]) =>
          values.has(name) ? !fits(field, values.get(name)) : field.optional !== true,
        );
        return wrong.length > 0
          ? {
              issues: wrong.map(([name, { type }]) => ({
                message: `Expected \`${name}\` as ${type}`,
              })),
            }
          : { value: read(checked(values)) };
      },
      jsonSchema: { input: shape, output: shape },
    },
  };
  return res;
}

export const command: Schema<Loose<Command, 'args'>, Command> = build(
  {
    program: { ...text, description: 'The program, such as `ls`. No shell reads it' },
    args: {
      type: 'array',
      items: text,
      description: 'Its arguments, each on its own. They are passed on as they are',
      optional: true,
    },
  },
  (input) => ({ program: input.text('program') ?? '', args: input.list('args') }),
);

export const reading: Schema<Loose<Reading, 'line' | 'column'>, Reading> = build(
  {
    path: file,
    line: { ...count, description: 'The line to start at. 1 by default', optional: true },
    column: {
      ...count,
      description: 'The character of the line to start at, only for very long lines',
      optional: true,
    },
  },
  (input) => ({
    path: input.text('path') ?? '',
    line: input.count('line'),
    column: input.count('column'),
  }),
);

export const writing: Schema<Writing> = build(
  { path: file, text: { ...text, description: 'All that the file will have' } },
  (input) => ({ path: input.text('path') ?? '', text: input.text('text') ?? '' }),
);

export const editing: Schema<Loose<Editing, 'all'>, Editing> = build(
  {
    path: file,
    old: { ...text, description: 'The text to replace, exactly as it is in the file' },
    new: { ...text, description: 'The text to put there' },
    all: {
      ...flag,
      description: 'Replaces it wherever it is. Otherwise it must be there only once',
      optional: true,
    },
  },
  (input) => ({
    path: input.text('path') ?? '',
    old: input.text('old') ?? '',
    new: input.text('new') ?? '',
    all: input.flag('all'),
  }),
);

export const looking: Schema<Loose<Looking, 'path' | 'deep'>, Looking> = build(
  {
    path: folder,
    deep: { ...flag, description: 'Also lists all folders below', optional: true },
  },
  (input) => ({ path: input.text('path') ?? '.', deep: input.flag('deep') }),
);

export const seeking: Schema<Loose<Seeking, 'text' | 'name' | 'path' | 'regex'>, Seeking> = build(
  {
    text: { ...text, description: 'The text to look for in files', optional: true },
    regex: {
      ...flag,
      description: 'Reads `text` as an extended regular expression',
      optional: true,
    },
    name: {
      ...text,
      description: 'Only files with this name. `*` stands for any letters, as in `*.ts`',
      optional: true,
    },
    path: folder,
  },
  (input) => ({
    text: input.text('text'),
    name: input.text('name'),
    path: input.text('path') ?? '.',
    regex: input.flag('regex'),
  }),
);

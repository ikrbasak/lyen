import type { Schema } from '@lyen/core';
import type { Action, Target } from '#src/options';

/** Where to scroll. */
export type Way = Extract<Action, { readonly type: 'scroll' }>['to'];

// Written by hand, because this package does not depend on a validator.
const kinds = {
  url: { type: 'string', description: 'The whole address, with https://' },
  page: { type: 'string', description: 'The name of the page, as in the last result' },
  tab: { type: 'string', description: 'The page whose tab to use. A new tab by default' },
  ref: { type: 'string', description: 'The reference of the element, such as "e5"' },
  element: {
    type: 'string',
    description: 'What the element is, copied from the page, such as `button "Pay"`',
  },
  from: { type: 'integer', description: 'Where to begin: `next` of the last part' },
  text: { type: 'string' },
  key: { type: 'string', description: 'Such as "Enter", "Escape" or "Control+A"' },
  options: { type: 'array', items: { type: 'string' }, description: 'The options to select' },
  to: { type: 'string', enum: ['up', 'down', 'top', 'end'] },
  seconds: { type: 'number', description: 'How long to wait' },
  name: { type: 'string', description: 'Which one' },
} as const;

const ways: readonly unknown[] = kinds.to.enum;

type Kinds = typeof kinds;
type Key = keyof Kinds;

type Value<TKey extends Key> = TKey extends 'options'
  ? readonly string[]
  : TKey extends 'to'
    ? Way
    : Kinds[TKey]['type'] extends 'string'
      ? string
      : number;

type Input<TKey extends Key, TMore extends Key> = { readonly [TName in TKey]: Value<TName> } & {
  readonly [TName in TMore]?: Value<TName>;
};

function fits(key: Key, value: unknown): boolean {
  if (key === 'options') {
    return Array.isArray(value) && value.every((item) => typeof item === 'string');
  }
  if (key === 'to') {
    return ways.includes(value);
  }
  const { type } = kinds[key];
  if (type === 'string') {
    return typeof value === 'string';
  }
  const whole = type === 'number' || Number.isInteger(value);
  return typeof value === 'number' && value >= 0 && whole;
}

type Shape<TKey extends Key, TMore extends Key> = {
  readonly needs: readonly TKey[];
  readonly more?: readonly TMore[];
  /** The only values of `name`. */
  readonly names?: readonly string[];
};

/**
 * Makes the schema of an input.
 *
 * @param shape - Which fields it has.
 * @returns The schema.
 */
export function input<TKey extends Key, TMore extends Key = never>(
  shape: Shape<TKey, TMore>,
): Schema<Input<TKey, TMore>> {
  const { needs, more = [], names } = shape;
  const known: readonly unknown[] | undefined = names;
  const all: readonly Key[] = [...needs, ...more];
  function describe(): Record<string, unknown> {
    const fields = all.map((key) => [
      key,
      key === 'name' && names ? { ...kinds.name, enum: names } : kinds[key],
    ]);
    return {
      type: 'object',
      properties: Object.fromEntries(fields),
      required: needs,
      additionalProperties: false,
    };
  }
  function isinput(value: unknown): value is Input<TKey, TMore> {
    if (typeof value !== 'object' || value === null) {
      return false;
    }
    const fields = new Map<string, unknown>(Object.entries(value));
    return (
      (known?.includes(fields.get('name')) ?? true) &&
      needs.every((key) => fits(key, fields.get(key))) &&
      more.every((key) => fields.get(key) === undefined || fits(key, fields.get(key)))
    );
  }
  const expected = all.map((key) => `\`${key}\` as ${kinds[key].type}`).join(', ');
  const res: Schema<Input<TKey, TMore>> = {
    '~standard': {
      version: 1,
      vendor: 'lyen',
      validate: (value) =>
        isinput(value) ? { value } : { issues: [{ message: `Expected ${expected}` }] },
      jsonSchema: { input: describe, output: describe },
    },
  };
  return res;
}

/** An element of a page. */
export type Point = { readonly page: string } & Target;

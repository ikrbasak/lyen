import type { Schema } from '@lyen/core';
import { fromJsonSchema } from '@modelcontextprotocol/client';
import type { JsonSchemaType } from '@modelcontextprotocol/client';

function isschema(value: unknown): value is JsonSchemaType {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Turns a JSON Schema into a schema of Lyen. `TData` must be the type that it
 * describes. Throws if it is not a valid JSON Schema.
 *
 * @param json - The JSON Schema. Models see it as it is.
 * @returns A schema that checks values against it.
 */
export function schemaof<TData>(json: Readonly<Record<string, unknown>>): Schema<TData> {
  if (!isschema(json)) {
    throw new TypeError('A JSON Schema must be an object');
  }
  const { validate } = fromJsonSchema<TData>(json)['~standard'];
  const res: Schema<TData> = {
    '~standard': {
      version: 1,
      vendor: 'mcp',
      validate,
      // Whatever draft is asked for, the server's own words are the best there is.
      jsonSchema: { input: () => json, output: () => json },
    },
  };
  return res;
}

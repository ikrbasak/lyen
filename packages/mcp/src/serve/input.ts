import type { Schema } from '@lyen/core';
import { schemaof } from '#src/schema';
import { isbag } from '#src/serve/desk';
import type { Bag, Unit } from '#src/serve/desk';

const target = 'draft-2020-12';

/**
 * Describes the input of a tool to clients. It accepts everything, because
 * {@link check} says better what is wrong. Throws if the input is not an object.
 *
 * @param name - The name of the tool.
 * @param tool - The tool.
 * @returns A schema with the JSON Schema of the tool.
 */
export function describe(name: string, tool: Unit): Schema<Bag> {
  const json = tool.input['~standard'].jsonSchema.input({ target });
  if (json.type !== 'object') {
    throw new Error(`The input of "${name}" must be an object, because MCP knows no other`);
  }
  return {
    '~standard': {
      ...schemaof<Bag>(json)['~standard'],
      validate: (value) =>
        isbag(value) ? { value } : { issues: [{ message: 'Expected an object' }] },
    },
  };
}

/**
 * Leaves an agent only its prompt. Whose thread it goes on with, and what was
 * said before, is not for a client to say.
 *
 * @param tool - The tool.
 * @param input - What the client sent.
 * @returns The input to run it with.
 */
export function clean(tool: Unit, input: Bag): Bag {
  return tool.input['~standard'].vendor === 'lyen' ? { prompt: input.prompt } : input;
}

/**
 * Checks an input before anything runs, so that only the mistakes of the caller
 * are explained to the caller.
 *
 * @param tool - The tool.
 * @param input - What to check.
 * @returns What is wrong, or `undefined`.
 */
export async function check(tool: Unit, input: Bag): Promise<string | undefined> {
  const { issues } = await tool.input['~standard'].validate(input);
  if (!issues) {
    return undefined;
  }
  const lines = issues.map(({ message, path = [] }) => {
    const at = path.map((part) => String(typeof part === 'object' ? part.key : part)).join('.');
    return at === '' ? message : `${at}: ${message}`;
  });
  return `Invalid input: ${lines.join('; ')}`;
}

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Schema, Tool } from '@lyen/core';

/** A tool that needs nothing from an app. */
export type FileTool = Tool<Record<never, never>, never, Schema<{ file: string }>, string>;

function input(files: readonly string[]): Schema<{ file: string }> {
  function schema(): Record<string, unknown> {
    return {
      type: 'object',
      properties: { file: { type: 'string', enum: files } },
      required: ['file'],
      additionalProperties: false,
    };
  }
  return {
    '~standard': {
      version: 1,
      vendor: 'lyen',
      // Only the listed files, so no path can lead out of the folder.
      validate: (value) =>
        typeof value === 'object' &&
        value !== null &&
        'file' in value &&
        typeof value.file === 'string' &&
        files.includes(value.file)
          ? { value: { file: value.file } }
          : { issues: [{ message: `Expected one of these files: ${files.join(', ')}` }] },
      jsonSchema: { input: schema, output: schema },
    },
  };
}

export function reader(skill: string, dir: string, files: readonly string[]): FileTool {
  const tool: FileTool = {
    id: `${skill}-file`,
    name: `Read a file of ${skill}`,
    description: `Reads a file that belongs to the skill "${skill}"`,
    input: input(files),
    needs: [],
    approve: () => false,
    run: async ({ input: { file } }) => {
      const bytes = await readFile(path.join(dir, file));
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        throw new Error(`${file} is not a text file`);
      }
    },
  };
  return tool;
}

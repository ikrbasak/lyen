import { createKit } from '@lyen/core';
import type { Schema } from '@lyen/core';
import { library, placeof } from '#src/client/card';
import type { Client, ClientOptions } from '#src/client/options';
import { show } from '#src/client/result';
import { talk } from '#src/client/talk';
import { text } from '#src/data';
import { rule } from '#src/hosts';

const valid = /^[\w-]{1,64}$/u;

const shape = {
  type: 'object',
  properties: {
    prompt: {
      type: 'string',
      minLength: 1,
      description: 'The whole request. The agent knows nothing of this conversation.',
    },
  },
  required: ['prompt'],
  additionalProperties: false,
} as const;

const input: Schema<{ readonly prompt: string }> = {
  '~standard': {
    version: 1,
    vendor: 'lyen',
    validate: (value) => {
      const prompt = text(value, 'prompt');
      return prompt === undefined
        ? { issues: [{ message: 'A prompt is required', path: ['prompt'] }] }
        : { value: { prompt } };
    },
    jsonSchema: { input: () => shape, output: () => shape },
  },
};

const { tool: define } = createKit();

/**
 * Prepares the use of an agent that runs somewhere else and speaks version 1.0 of the A2A protocol.
 * Nothing is sent until it is used. Give its `tool` to an agent or a workflow, or pass the client to
 * `start` in `deps` and call `send` in a tool of your own.
 *
 * All that the agent sends is text from a stranger. Read "Trust" in the README. Throws if the id,
 * the address or a host is not valid.
 *
 * @param opts - The agent, and how to reach it.
 * @returns The client.
 *
 * @example
 * ```ts
 * const travel = createClient({
 *   id: 'travel',
 *   name: 'Travel agent',
 *   description: 'Plans trips and books trains',
 *   url: 'https://travel.example',
 *   headers: { authorization: `Bearer ${token}` },
 *   log,
 * });
 * ```
 */
export function createClient(opts: ClientOptions): Client {
  const { id, name, description, url, hosts = [] } = opts;
  if (!valid.test(id)) {
    throw new Error(`The id "${id}" must have 1 to 64 letters, digits, "-" and "_"`);
  }
  if (!['https:', 'http:'].includes(URL.parse(url)?.protocol ?? '')) {
    throw new Error(`"${url}" is not the address of a web page`);
  }
  if (hosts.some((host) => rule(host).name === undefined)) {
    throw new Error('`hosts` cannot be "*", because all of them get your headers');
  }
  const own = { ...opts, url: placeof(opts).href };
  const read = library(own);
  const res: Client = {
    id,
    name,
    description,
    tool: (more) =>
      define({
        ...more,
        id,
        name,
        description,
        input,
        needs: [],
        show,
        run: async ({ input: { prompt }, signal, emit, step, ask }) =>
          talk(own, read, prompt, { signal, emit, step, ask }),
      }),
    send: async (prompt, ctx = {}) => talk(own, read, prompt, ctx),
    card: async (signal) => {
      const { card } = await read(signal);
      return card;
    },
    check: async (signal) => {
      await read(signal, true);
    },
  };
  return res;
}

import type { Message } from '#src/agent/message';
import type { Schema } from '#src/tool/schema';

/** Who is talking, for agents with memory. */
export interface Talk {
  /** The conversation to continue. */
  readonly thread?: string;
  /** The person, whose facts are remembered across threads. */
  readonly user?: string;
}

/** What an agent takes: a text, or messages. */
export type Prompt =
  | string
  | ({ readonly prompt: string } & Talk)
  | ({ readonly messages: readonly Message[] } & Talk);

/** A prompt in its full form. */
export interface Turns extends Talk {
  readonly messages: readonly Message[];
}

function isrecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

const roles = new Set<unknown>(['system', 'user', 'assistant', 'tool']);

function ismessages(value: unknown): value is readonly Message[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((item) => isrecord(item) && roles.has(item.role) && 'content' in item)
  );
}

function read(value: unknown): Turns | undefined {
  if (typeof value === 'string') {
    return { messages: [{ role: 'user', content: value }] };
  }
  if (!isrecord(value)) {
    return undefined;
  }
  const { prompt, messages, thread, user } = value;
  const talk: Talk = {
    ...(typeof thread === 'string' && { thread }),
    ...(typeof user === 'string' && { user }),
  };
  if (typeof prompt === 'string') {
    return { messages: [{ role: 'user', content: prompt }], ...talk };
  }
  return ismessages(messages) ? { messages, ...talk } : undefined;
}

// Written by hand, because core does not depend on a validator.
export const prompt: Schema<Prompt, Turns> = {
  '~standard': {
    version: 1,
    vendor: 'lyen',
    validate: (value) => {
      const turns = read(value);
      return turns
        ? { value: turns }
        : { issues: [{ message: 'Expected a text, a prompt or a list of messages' }] };
    },
    jsonSchema: {
      input: () => ({
        type: 'object',
        properties: { prompt: { type: 'string', description: 'What to do, with all context' } },
        required: ['prompt'],
        additionalProperties: false,
      }),
      output: () => ({ type: 'object' }),
    },
  },
};

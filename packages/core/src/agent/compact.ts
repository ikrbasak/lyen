import type { Job, State } from '#src/agent/job';
import type { Message } from '#src/agent/message';
import type { ToolSpec } from '#src/agent/model';
import { recall, reread, shrink } from '#src/agent/shrink';
import type { Unit } from '#src/tool/exec';
import { json } from '#src/tool/schema';
import type { Schema } from '#src/tool/schema';

const cfg = { keep: 3, page: 20_000 } as const;

/**
 * How an agent keeps long conversations small.
 *
 * @example
 * ```ts
 * const compact: Compact = { tokens: 100_000 };
 * ```
 */
export type Compact = {
  /**
   * About how many tokens the messages may have, without the instructions and tools. Choose less
   * than the context of the model.
   */
  readonly tokens: number;
};

/** What makes the conversation of one run fit. */
export type Press = {
  /** The conversation as the model gets it: first the history, then what the run has. */
  readonly view: (state: State) => readonly Message[];
};

type Query = { readonly call: string; readonly from: number };

function shape(): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      call: { type: 'string', description: 'The id of the call, from the note' },
      from: { type: 'integer', description: 'The character to start at. 0 by default' },
    },
    required: ['call'],
    additionalProperties: false,
  };
}

function read(value: unknown): Query | undefined {
  if (typeof value !== 'object' || value === null || !('call' in value)) {
    return undefined;
  }
  const { call } = value;
  const from = 'from' in value ? value.from : 0;
  return typeof call === 'string' && typeof from === 'number' && Number.isInteger(from) && from >= 0
    ? { call, from }
    : undefined;
}

// Written by hand, because core does not depend on a validator.
const input: Schema<Query> = {
  '~standard': {
    version: 1,
    vendor: 'lyen',
    validate: (value) => {
      const query = read(value);
      return query ? { value: query } : { issues: [{ message: 'Expected the id of a `call`' }] };
    },
    jsonSchema: { input: shape, output: shape },
  },
};

const about = {
  id: reread,
  name: 'Read a result again',
  description:
    'Returns the full result of an earlier call that was shortened to save space. Long ones come in parts.',
  input,
} as const;

const spec: { value?: ToolSpec } = {};

function specof(): ToolSpec {
  spec.value ??= { name: reread, description: about.description, input: json(input) };
  return spec.value;
}

// One part of a result, so that reading it again cannot fill the context.
function part(text: string, from: number): unknown {
  const end = from + cfg.page;
  const more = end < text.length && { next: end };
  return { text: text.slice(from, end).toWellFormed(), length: text.length, ...more };
}

/**
 * Lets an agent have long conversations, if it has `compact`.
 *
 * @param job - The agent's settings and the run it is part of.
 * @param first - Where the run stands.
 * @returns The job with what keeps it small, and a tool to read results again.
 */
export function compacted(job: Job, first: State): Job {
  const { compact } = job;
  if (!compact) {
    return job;
  }
  // The tool reads what is saved, which is always whole.
  const now = { state: first };
  const room = { limit: compact.tokens, keep: cfg.keep };
  function whole({ messages }: State): readonly Message[] {
    return [...job.history, ...job.messages, ...messages];
  }
  const tool: Unit = {
    ...about,
    needs: [],
    approve: () => false,
    run: async ({ input: value }) => {
      const query = read(value);
      const text = query && recall(whole(now.state), query.call);
      if (text === undefined) {
        throw new Error('There is no result of this call');
      }
      return part(text, query?.from ?? 0);
    },
  };
  const press: Press = {
    view: (state) => {
      now.state = state;
      return shrink(whole(state), room);
    },
  };
  return {
    ...job,
    press,
    tools: { ...job.tools, [reread]: tool },
    specs: [...job.specs, specof()],
  };
}

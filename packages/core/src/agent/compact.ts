import type { Job, State } from '#src/agent/job';
import type { Message } from '#src/agent/message';
import type { ModelRequest, ToolSpec } from '#src/agent/model';
import { recall, reread, shrink } from '#src/agent/shrink';
import type { Again } from '#src/agent/step';
import { total } from '#src/agent/weight';
import type { Unit } from '#src/tool/exec';
import { json } from '#src/tool/schema';
import type { Schema } from '#src/tool/schema';

const cfg = {
  /** How many of the last messages with results stay whole, also once a model has said it is full. */
  keep: { usual: 3, full: 1 },
  page: 20_000,
  /** How often to ask again when a model is full, and how much shorter the messages must be. */
  full: { tries: 3, part: 0.7 },
} as const;

/**
 * How an agent keeps long conversations small.
 *
 * @example
 * ```ts
 * const compact: Compact = { tokens: 100_000 };
 * ```
 */
export type Compact =
  /** Only when a model says that the conversation is too long. */
  | true
  | {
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
  /** Prepares to ask again if the model has no room for a step. */
  readonly fit: (state: State, build: (state: State) => ModelRequest) => Fit;
};

/** Shortens one request for as long as a model rejects it. */
export type Fit = {
  readonly again: Again;
  /** The state that the last request was made from. */
  readonly state: () => State;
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

type Start = { readonly state: State; readonly build: (state: State) => ModelRequest };

function fitter({ id, scope }: Job, { view }: Press, { state, build }: Start): Fit {
  const now = { state, tries: 0 };
  function shorter(model: string): ModelRequest | undefined {
    const size = total(view(now.state));
    const next: State = { ...now.state, cap: Math.floor(size * cfg.full.part) };
    if (now.tries >= cfg.full.tries || total(view(next)) >= size) {
      return undefined;
    }
    now.tries += 1;
    now.state = next;
    scope.log.warn({ agent: id, run: scope.id, model }, 'Context full, shortening old results');
    return build(next);
  }
  const res: Fit = { state: () => now.state, again: async (model) => shorter(model.id) };
  return res;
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
  if (compact === undefined) {
    return job;
  }
  // The tool reads what is saved, which is always whole.
  const now = { state: first };
  const most = compact === true ? Infinity : compact.tokens;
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
      const { cap = Infinity } = state;
      const keep = cap === Infinity ? cfg.keep.usual : cfg.keep.full;
      return shrink(whole(state), { limit: Math.min(most, cap), keep });
    },
    fit: (state, build) => fitter(job, press, { state, build }),
  };
  return {
    ...job,
    press,
    tools: { ...job.tools, [reread]: tool },
    specs: [...job.specs, specof()],
  };
}

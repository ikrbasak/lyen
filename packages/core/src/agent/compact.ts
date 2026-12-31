import { attach } from '#src/agent/attach';
import { clerk, condensed } from '#src/agent/gist';
import type { Clerk } from '#src/agent/gist';
import type { Job, State } from '#src/agent/job';
import type { Message } from '#src/agent/message';
import type { Model, ModelRequest, ToolSpec } from '#src/agent/model';
import { recall, reread, shrink } from '#src/agent/shrink';
import type { Again } from '#src/agent/step';
import { total } from '#src/agent/weight';
import type { Scope } from '#src/run/scope';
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
 * const compact: Compact = { tokens: 100_000, model: small };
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
      /**
       * Sums up older messages of a run before the limit is reached, while the agent goes on. A
       * small and fast model is enough. Its tokens count towards `usage` and `limit`.
       */
      readonly model?: Model;
    };

/** What makes the conversation of one run fit. */
export type Press = {
  /** The conversation as the model gets it: first the history, then what the run has. */
  readonly view: (state: State) => readonly Message[];
  /** Prepares to ask again if the model has no room for a step. */
  readonly fit: (state: State, build: (state: State) => ModelRequest, scope: Scope) => Fit;
} & Pick<Clerk, 'ready' | 'take' | 'close'>;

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

type Desk = { readonly press: Press; readonly clerk: Clerk | undefined; readonly scope: Scope };
type Start = { readonly state: State; readonly build: (state: State) => ModelRequest };

function fitter(id: string, { press, clerk: sums, scope }: Desk, { state, build }: Start): Fit {
  const now = { state, tries: 0 };
  // Results first, because that costs nothing.
  async function shorter(size: number): Promise<State> {
    const next: State = { ...now.state, cap: Math.floor(size * cfg.full.part) };
    if (!sums || total(press.view(next)) < size) {
      return next;
    }
    const summed = await sums.rush(next);
    await scope.save?.(summed);
    return summed;
  }
  async function again(model: Model): Promise<ModelRequest | undefined> {
    const size = total(press.view(now.state));
    if (now.tries >= cfg.full.tries) {
      return undefined;
    }
    now.tries += 1;
    now.state = await shorter(size);
    if (total(press.view(now.state)) >= size) {
      return undefined;
    }
    scope.log.warn({ agent: id, run: scope.id, model: model.id }, 'Context full, trying with less');
    return build(now.state);
  }
  const res: Fit = { state: () => now.state, again };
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
  function limit({ cap = Infinity }: State): number {
    return Math.min(most, cap);
  }
  const tool: Unit = {
    ...about,
    needs: [],
    approve: () => false,
    run: async ({ input: value }) => {
      const query = read(value);
      const old =
        query && recall([...job.history, ...job.messages, ...now.state.messages], query.call);
      if (!old) {
        throw new Error('There is no result of this call');
      }
      const from = query?.from ?? 0;
      const res = part(old.text, from);
      // Its files come with the first part only.
      return from === 0 && old.files.length > 0 ? attach(res, old.files) : res;
    },
  };
  function view(state: State): readonly Message[] {
    now.state = state;
    const keep = state.cap === undefined ? cfg.keep.usual : cfg.keep.full;
    const list = [...job.history, ...job.messages, ...condensed(state)];
    return shrink(list, { limit: limit(state), keep });
  }
  const model = compact === true ? undefined : compact.model;
  const sums = model && clerk(job, { model, limit, view });
  const press: Press = {
    view,
    fit: (state, build, scope) => {
      sums?.begin(state);
      return fitter(job.id, { press, clerk: sums, scope }, { state, build });
    },
    ready: () => sums?.ready() ?? false,
    take: (state) => sums?.take(state) ?? state,
    close: () => sums?.close(),
  };
  return {
    ...job,
    press,
    tools: { ...job.tools, [reread]: tool },
    specs: [...job.specs, specof()],
  };
}

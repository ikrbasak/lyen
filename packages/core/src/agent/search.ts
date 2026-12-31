import type { Message } from '#src/agent/message';
import type { Skills } from '#src/agent/skill';
import { lookup } from '#src/agent/words';
import type { Listed, Lookup } from '#src/agent/words';
import { root } from '#src/run/scope';
import type { Scope } from '#src/run/scope';
import { createVectors } from '#src/service/vectors';
import type { Embedder, Vectors } from '#src/service/vectors';
import type { Bag, Unit } from '#src/tool/exec';
import type { Schema } from '#src/tool/schema';
import type { Tools } from '#src/tool/tools';

const defaults = { top: 5 } as const;
// How many vectors to keep for sets of tools that change.
const cfg = { known: 10_000 } as const;

/**
 * How an agent searches its tools.
 *
 * @example
 * ```ts
 * const office = agent({ ...rest, tools: { clock, ...more }, search: { always: ["clock"] } });
 * ```
 */
export type SearchOptions<TName extends string = string> = {
  /** The tools that the model sees from the start. The search shows the others. */
  readonly always?: readonly TName[];
  /** The most tools that one search shows. 5 by default. */
  readonly top?: number;
  /**
   * Finds tools by what they mean instead of by their words. The tools are embedded at the first
   * search of each process. If it fails, that is logged and words are used.
   */
  readonly embedder?: Embedder;
};

/** The name of the tool that finds other tools. */
export const toolbox = 'toolbox';

/** The search of one agent. */
export type Finder = {
  readonly tool: Unit;
  /** The tools that must be found before they can be used. */
  readonly covers: ReadonlySet<string>;
};

function shape(): Record<string, unknown> {
  return {
    type: 'object',
    properties: { query: { type: 'string', description: 'What the tool should do, in key words' } },
    required: ['query'],
    additionalProperties: false,
  };
}

function isquery(value: unknown): value is { query: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'query' in value &&
    typeof value.query === 'string'
  );
}

// Written by hand, because core does not depend on a validator.
const input: Schema<{ query: string }> = {
  '~standard': {
    version: 1,
    vendor: 'lyen',
    validate: (value) =>
      isquery(value)
        ? { value: { query: value.query } }
        : { issues: [{ message: 'Expected a query' }] },
    jsonSchema: { input: shape, output: shape },
  },
};

/** The vectors of tools by their text, for sets of tools that change. */
export type Known = Map<string, readonly number[]>;

function ranker(
  list: readonly Listed[],
  { top = defaults.top, embedder }: SearchOptions,
  known: Known = new Map(),
): (query: string, scope: Scope) => Promise<readonly string[]> {
  // Made at the first search, once per agent.
  const memo: { words?: Lookup; vectors?: Vectors } = {};

  async function prepare(from: Embedder, signal: AbortSignal): Promise<Vectors> {
    const texts = list.map(({ key, name, description }) =>
      [...new Set([key, name, description])].join(': '),
    );
    const fresh = texts.filter((text) => !known.has(text));
    const found = fresh.length > 0 ? await from.embed(fresh, signal) : [];
    if (known.size + fresh.length > cfg.known) {
      known.clear();
    }
    for (const [at, vector] of found.entries()) {
      known.set(fresh[at] ?? '', vector);
    }
    const vectors = createVectors();
    await vectors.set(
      list.flatMap(({ key: id }, at) => {
        const vector = known.get(texts[at] ?? '');
        return vector ? [{ id, vector, data: {} }] : [];
      }),
    );
    return vectors;
  }

  async function near(from: Embedder, query: string, signal: AbortSignal): Promise<string[]> {
    memo.vectors ??= await prepare(from, signal);
    const [vector] = await from.embed([query], signal);
    const found = vector ? await memo.vectors.find({ vector, top }) : [];
    return found.map(({ id }) => id);
  }

  return async (query, { signal, log, id: run }) => {
    if (embedder) {
      try {
        return await near(embedder, query, signal);
      } catch (error) {
        signal.throwIfAborted();
        log.warn({ run, err: error }, 'Embedding failed, searching tools by words');
      }
    }
    memo.words ??= lookup(list);
    return memo.words(query, top);
  };
}

function seek(
  id: string,
  { all, skills }: { readonly all: Tools<Bag>; readonly skills: Skills<Bag> },
  search: SearchOptions,
  known: Known | undefined,
): Finder {
  if (Object.hasOwn(all, toolbox)) {
    throw new Error(`Agent "${id}" searches its tools, so none can be named "${toolbox}"`);
  }
  const taught = Object.values(skills).flatMap(({ tools }) => Object.keys(tools));
  const shown = new Set([...(search.always ?? []), ...taught]);
  const list = Object.entries(all)
    .filter(([key]) => !shown.has(key))
    .map(([key, { name, description }]): Listed => ({ key, name, description }));
  const rank = ranker(list, search, known);
  const tool: Unit = {
    id: toolbox,
    name: 'Find tools',
    description: [
      `Finds tools by what they do. There are ${list.length} more tools that you do not see yet.`,
      'Search before you say that you cannot do something. You can call what it finds in your next step.',
    ].join('\n'),
    input,
    needs: [],
    approve: () => false,
    run: async ({ input: value, scope = root() }) => {
      const found = isquery(value) ? await rank(value.query, scope) : [];
      return found.length > 0 ? { found } : { found, hint: 'No tool fits. Try other words.' };
    },
  };
  return { tool, covers: new Set(list.map(({ key }) => key)) };
}

/**
 * Prepares the search of an agent. Tools of skills are left out, because a
 * skill shows them.
 *
 * @param id - The agent.
 * @param opts - What the agent was given as `search`.
 * @param known - Keeps vectors from one set of tools to the next.
 * @returns A function that makes the search for a set of tools and skills. It throws if a tool has the name of the search.
 */
export function finder(
  id: string,
  opts: true | SearchOptions,
  known?: Known,
): (all: Tools<Bag>, skills: Skills<Bag>) => Finder {
  return (all, skills) => seek(id, { all, skills }, opts === true ? {} : opts, known);
}

/**
 * Reads which tools were found from the messages, so it is right after a pause,
 * a crash, or in a later turn as well.
 *
 * @param messages - The conversation so far.
 * @returns The names of the tools.
 */
export function discovered(messages: readonly Message[]): ReadonlySet<string> {
  const names = new Set<string>();
  for (const message of messages) {
    for (const { name, failed, data } of message.role === 'tool' ? message.content : []) {
      const hit = name === toolbox && !failed && typeof data === 'object' && data !== null;
      for (const found of hit && 'found' in data && Array.isArray(data.found) ? data.found : []) {
        names.add(String(found));
      }
    }
  }
  return names;
}

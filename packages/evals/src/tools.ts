import type { Scorer } from '#src/scorer';

/** The answer of an agent, with its messages. */
export type ToolSample = {
  readonly data: {
    readonly messages: readonly { readonly role: string; readonly content: unknown }[];
  };
};

/** What {@link calls} looks for. */
export type CallsOptions = {
  /** The keys of the tools that must be called. Others may be called too. */
  readonly tools?: readonly string[];
  /** Whether they must come in this order. Others may come between. */
  readonly ordered?: boolean;
  /** The keys of tools that must not be called. One call makes the score 0. */
  readonly never?: readonly string[];
  /** The most calls of all tools together. One more makes the score 0. */
  readonly max?: number;
};

type Block = { readonly id: unknown; readonly name: string; readonly failed: boolean };

function blocks({ data }: ToolSample, type: 'call' | 'result'): readonly Block[] {
  return data.messages.flatMap(({ content }) => {
    const list: readonly unknown[] = Array.isArray(content) ? content : [];
    return list.flatMap((block) =>
      typeof block === 'object' &&
      block !== null &&
      'type' in block &&
      block.type === type &&
      'name' in block
        ? [
            {
              id: 'id' in block ? block.id : undefined,
              name: String(block.name),
              failed: 'failed' in block && block.failed === true,
            },
          ]
        : [],
    );
  });
}

// What must not happen, if it did.
function broken(names: readonly string[], opts: CallsOptions): string | undefined {
  const { never = [], max = Infinity } = opts;
  const bad = never.filter((name) => names.includes(name));
  if (bad.length > 0) {
    return `Must not be called: ${bad.join(', ')}`;
  }
  return names.length > max ? `More than ${max} calls` : undefined;
}

// How many of the tools were called, from 0 to 1.
function share(names: readonly string[], tools: readonly string[], ordered: boolean): number {
  let from = 0;
  const missing = tools.filter((tool) => {
    const at = names.indexOf(tool, from);
    from = ordered && at !== -1 ? at + 1 : from;
    return at === -1;
  });
  return tools.length === 0 ? 1 : 1 - missing.length / tools.length;
}

/**
 * How many of the tools an agent should call it did call. Without options, the
 * tools are the field `tools` of each case. A tool of `never`, or more calls
 * than `max`, make the score 0.
 *
 * @param opts - The tools, for all cases.
 * @returns A scorer with the id `calls`, for the answers of agents.
 *
 * @example
 * ```ts
 * const scorers = [calls({ tools: ["order", "refund"], ordered: true, never: ["delete"], max: 5 })];
 * ```
 */
export function calls(opts: CallsOptions): Scorer<ToolSample, 'calls'>;
export function calls(): Scorer<ToolSample & { readonly tools: readonly string[] }, 'calls'>;
export function calls(
  opts?: CallsOptions,
): Scorer<ToolSample & { readonly tools?: readonly string[] }, 'calls'> {
  const scorer: Scorer<ToolSample & { readonly tools?: readonly string[] }, 'calls'> = {
    id: 'calls',
    name: 'Calls',
    description: 'Called the right tools',
    score: (sample) => {
      const names = blocks(sample, 'call').map(({ name }) => name);
      const tools = (opts ? opts.tools : sample.tools) ?? [];
      const reason = `Called: ${names.join(', ')}`;
      const bad = broken(names, opts ?? {});
      return bad === undefined
        ? { score: share(names, tools, opts?.ordered ?? false), reason }
        : { score: 0, reason: `${bad}. ${reason}` };
    },
  };
  return scorer;
}

/**
 * How many of the tool calls of an agent worked. A call that failed, was
 * declined or has no result counts as 0. Without any call, the score is 1.
 *
 * @returns A scorer with the id `worked`, for the answers of agents.
 *
 * @example
 * ```ts
 * const scorers = [calls({ tools: ["order"] }), worked()];
 * ```
 */
export function worked(): Scorer<ToolSample, 'worked'> {
  const scorer: Scorer<ToolSample, 'worked'> = {
    id: 'worked',
    name: 'Worked',
    description: 'The tool calls did not fail',
    score: (sample) => {
      const asked = blocks(sample, 'call');
      const good = new Set(
        blocks(sample, 'result').flatMap(({ id, failed }) => (failed ? [] : [id])),
      );
      const bad = asked.filter(({ id }) => !good.has(id));
      return bad.length === 0
        ? { score: 1 }
        : {
            score: 1 - bad.length / asked.length,
            reason: `Failed: ${bad.map(({ name }) => name).join(', ')}`,
          };
    },
  };
  return scorer;
}

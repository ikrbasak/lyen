import { newid } from '#src/run/id';
import type { State } from '#src/agent/job';
import type { Block, CallBlock, FileBlock, Message, SourceBlock } from '#src/agent/message';
import type { HostedSpec, HostedTool, ModelPart } from '#src/agent/model';
import type { Event, Scope } from '#src/run/scope';

/**
 * Names the tools that a provider runs. Throws if another tool has the same
 * name, because the model could not tell them apart.
 *
 * @param id - The agent.
 * @param hosted - The tools by name.
 * @param taken - The names of all other tools.
 * @returns The tools with the names.
 */
export function host(
  id: string,
  hosted: Readonly<Record<string, HostedTool>>,
  taken: readonly string[],
): readonly HostedSpec[] {
  const names = new Set(taken);
  const twice = Object.keys(hosted).find((name) => names.has(name));
  if (twice !== undefined) {
    throw new Error(`Agent "${id}" has two tools named "${twice}"`);
  }
  return Object.entries(hosted).map(([name, { kind, args, providers, late = false }]) => ({
    name,
    kind,
    args,
    providers,
    late,
  }));
}

/**
 * Finds the calls whose result the provider has not sent.
 *
 * @param blocks - What a model wrote.
 * @returns The calls.
 */
export function unanswered(blocks: readonly Block[]): readonly CallBlock[] {
  const done = new Set(blocks.flatMap((block) => (block.type === 'result' ? block.id : [])));
  return blocks.flatMap((block) =>
    block.type === 'call' && block.by !== undefined && !done.has(block.id) ? [block] : [],
  );
}

export function islate(specs: readonly HostedSpec[], { name }: CallBlock): boolean {
  return specs.some((spec) => spec.name === name && spec.late === true);
}

/**
 * Whether the model stopped in the middle of its turn, because a tool of its
 * provider is not done. It goes on when it is asked again.
 *
 * @param specs - The tools that the provider runs.
 * @param state - How far the agent is.
 * @returns Whether to ask it again.
 */
export function owed(specs: readonly HostedSpec[], state: State): boolean {
  const { messages, reason } = state;
  const last = messages.at(-1);
  return (
    last?.role === 'assistant' &&
    (reason === 'stop' || reason === 'calls') &&
    unanswered(last.content).some((call) => islate(specs, call))
  );
}

/** Tells whoever streams a run what a model wrote. */
export type Teller = {
  readonly tell: (part: Exclude<ModelPart, { type: 'finish' | 'warning' }>) => void;
  /** Ends the calls that will get no result, so that nobody waits for one. */
  readonly close: (blocks: readonly Block[]) => void;
};

function happening(
  part: Exclude<ModelPart, { type: 'finish' | 'warning' }>,
  message: string,
  path: readonly string[],
): Event | undefined {
  if (part.type === 'source') {
    return { type: 'source', source: part, message, path };
  }
  if (part.type === 'file') {
    return { type: 'file', file: part, message, path };
  }
  if (part.type === 'call') {
    const { id: call, by, name, input } = part;
    // A call without a provider is told once Lyen runs it.
    return by === undefined ? undefined : { type: 'start', input, call, by, path: [...path, name] };
  }
  if (part.type === 'result') {
    const { id: call, by, name, data, failed } = part;
    const own = { call, by, path: [...path, name] };
    return failed
      ? { type: 'fail', error: typeof data === 'string' ? data : JSON.stringify(data), ...own }
      : { type: 'end', data, ...own };
  }
  return part.text === '' ? undefined : { type: part.type, text: part.text, message, path };
}

/**
 * Prepares to tell about one message of a model.
 *
 * @param scope - The run it is part of.
 * @param specs - The tools that the provider runs.
 * @returns What to call for each part, and at the end.
 */
export function teller(scope: Scope, specs: readonly HostedSpec[] = []): Teller {
  const { emit, path } = scope;
  const message = newid();
  const res: Teller = {
    tell: (part) => {
      const event = emit && happening(part, message, path);
      if (event) {
        emit(event);
      }
    },
    close: (blocks) => {
      for (const call of unanswered(blocks)) {
        if (!islate(specs, call)) {
          const { id, by = '', name } = call;
          res.tell({ type: 'result', id, by, name, data: undefined, failed: false });
        }
      }
    },
  };
  return res;
}

function written(messages: readonly Message[]): readonly Block[] {
  return messages.flatMap(({ role, content }) => (role === 'assistant' ? content : []));
}

/**
 * Collects the sources of an answer. One that comes several times is listed
 * once, with all that is known about it.
 *
 * @param messages - The messages of a run.
 * @returns The sources, in the order they came first.
 */
export function sourcesof(messages: readonly Message[]): readonly SourceBlock[] {
  const all = new Map<string, SourceBlock>();
  for (const block of written(messages)) {
    if (block.type === 'source') {
      const key = block.url ?? block.id;
      all.set(key, { ...all.get(key), ...block });
    }
  }
  return [...all.values()];
}

/**
 * Collects the files that a model made.
 *
 * @param messages - The messages of a run.
 * @returns The files, in order.
 */
export function filesof(messages: readonly Message[]): readonly FileBlock[] {
  return written(messages).flatMap((block) => (block.type === 'file' ? [block] : []));
}

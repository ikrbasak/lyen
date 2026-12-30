import type { Block, FileBlock, Message, ResultBlock } from '#src/agent/message';
import { GuardError } from '#src/run/error';
import { details } from '#src/run/scope';
import type { Run, Scope } from '#src/run/scope';
import type { Bag } from '#src/tool/exec';

/**
 * What a guard looks at: what people send, what the model writes, or what tools
 * return.
 */
export type Side = 'input' | 'output' | 'result';

/** What a guard gets. */
export interface Checked<TDeps> {
  readonly text: string;
  readonly on: Side;
  readonly deps: TDeps;
  readonly run: Run;
  readonly signal: AbortSignal;
  /** The run, for a guard that asks a model. */
  readonly scope: Scope;
}

/** What a guard decides. Nothing lets the text pass as it is. */
export type Verdict = { readonly block: string } | { readonly text: string } | undefined;

/** What the `guard` function of a kit takes. */
export interface GuardOptions<TDeps, TKey extends keyof TDeps> {
  /** Names it in errors and logs. */
  readonly id: string;
  /** What people see. */
  readonly name: string;
  /** Tells people what it does. */
  readonly description: string;
  /** Which texts it looks at. */
  readonly on: readonly Side[];
  readonly needs: readonly TKey[];
  /** Returns a reason to block the text, another text to use instead, or nothing. */
  check(ctx: Checked<Pick<TDeps, TKey>>): Verdict | Promise<Verdict>;
}

/**
 * A rule for the text that goes in and out of an agent. Create one with the
 * `guard` function of a kit, or use one that is built in, such as {@link pii}.
 */
export type Guard<TDeps, TKey extends keyof TDeps> = GuardOptions<TDeps, TKey>;

/** Guards in the order they run. */
export type Guards<TDeps> = readonly Guard<TDeps, keyof TDeps>[];

export function protect<TDeps, TKey extends keyof TDeps>(
  opts: GuardOptions<TDeps, TKey>,
): Guard<TDeps, TKey> {
  return opts;
}

/** The guards of one run. */
export interface Fence {
  /** Whether any guard looks at this side. */
  readonly has: (on: Side) => boolean;
  /** Returns the messages with the texts of people checked. */
  readonly input: (messages: readonly Message[]) => Promise<readonly Message[]>;
  /** Returns what the model wrote, checked. */
  readonly output: (blocks: readonly Block[]) => Promise<readonly Block[]>;
  /** Returns what a tool returned, checked. */
  readonly result: (block: ResultBlock) => Promise<ResultBlock>;
}

/**
 * Puts guards around one run. Each guard gets the text that the one before it
 * returned. Rejects with a {@link GuardError} when one blocks.
 *
 * @param guards - The guards of an agent.
 * @param deps - All dependencies of the agent.
 * @param scope - The run.
 * @returns The checks for each side.
 */
export function fence(guards: Guards<Bag>, deps: Bag, scope: Scope): Fence {
  const run = details(scope);
  async function check(on: Side, first: string): Promise<string> {
    let text = first;
    for (const guard of guards.filter((item) => item.on.includes(on))) {
      const own = Object.fromEntries(guard.needs.map((key) => [key, deps[key]]));
      const { signal } = scope;
      const res = await guard.check({ text, on, deps: own, run, signal, scope });
      if (res && 'block' in res) {
        scope.log.warn({ guard: guard.id, run: scope.id, on, reason: res.block }, 'Guard blocked');
        throw new GuardError(guard.id, on, res.block);
      }
      text = res ? res.text : text;
    }
    return text;
  }
  async function texts<TBlock extends Block | FileBlock>(
    on: Side,
    blocks: readonly TBlock[],
  ): Promise<readonly TBlock[]> {
    return Promise.all(
      blocks.map(async (block) => {
        if (block.type !== 'text') {
          return block;
        }
        const text = await check(on, block.text);
        return text === block.text ? block : Object.assign(structuredClone(block), { text });
      }),
    );
  }
  async function person(message: Message): Promise<Message> {
    if (message.role !== 'user') {
      return message;
    }
    const { content } = message;
    if (typeof content === 'string') {
      return { role: 'user', content: await check('input', content) };
    }
    return { role: 'user', content: await texts('input', content) };
  }
  const res: Fence = {
    has: (on) => guards.some((guard) => guard.on.includes(on)),
    input: async (messages) => Promise.all(messages.map(async (message) => person(message))),
    output: async (blocks) => texts('output', blocks),
    result: async (block) => {
      const text = typeof block.data === 'string' ? block.data : JSON.stringify(block.data);
      const next = await check('result', text);
      return next === text ? block : { ...block, data: next };
    },
  };
  return res;
}

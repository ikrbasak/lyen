import type { Block, FileBlock, HostedResult, Message, ResultBlock } from '#src/agent/message';
import { checker } from '#src/guard/check';
import { sift } from '#src/guard/live';
import type { Live, Sieve } from '#src/guard/live';
import type { Run, Scope } from '#src/run/scope';
import type { Bag } from '#src/tool/exec';

/**
 * What a guard looks at: what people send, what the model writes, or what tools
 * return.
 */
export type Side = 'input' | 'output' | 'result';

/** What a guard gets. */
export type Checked<TDeps> = {
  readonly text: string;
  /**
   * The beginning of the same text, which this guard has already let through. Empty unless the guard
   * is `live` and the text comes in pieces.
   */
  readonly before: string;
  readonly on: Side;
  readonly deps: TDeps;
  readonly run: Run;
  readonly signal: AbortSignal;
  /** The run, for a guard that asks a model. */
  readonly scope: Scope;
};

/**
 * What a guard decides if it refuses a text. `block` ends the run, or gives the
 * reason to the model if it was the result of a tool. `retry` lets the model
 * write another answer after it has read the reason; on any other side it is
 * the same as `block`.
 */
export type Refusal = { readonly block: string } | { readonly retry: string } | undefined;

/** What a guard decides. Nothing lets the text pass as it is. */
export type Verdict = Refusal | { readonly text: string };

type Rule<TDeps, TKey extends keyof TDeps> = {
  /** Names it in errors and logs. */
  readonly id: string;
  /** What people see. */
  readonly name: string;
  /** Tells people what it does. */
  readonly description: string;
  /** Which texts it looks at. */
  readonly on: readonly Side[];
  readonly needs: readonly TKey[];
  /**
   * How often it may ask for another answer in one run. After that, `retry` blocks. Twice by
   * default.
   */
  readonly retry?: { readonly max: number };
  /**
   * Checks an answer in pieces while it is written, so that people can read along. Without it, the
   * whole answer is held back until it was checked, and so it is if any other guard on the output
   * lacks it. `size` cuts after a sentence once there are so many characters. A function
   * gets what was not checked yet, and returns how many characters of it can be checked now.
   *
   * What a guard refuses is never shown, but what came before it is, and cannot be taken back. A
   * guard also cannot see what comes later. So use it only if each piece can be judged by itself and
   * by what was `before`.
   */
  readonly live?: Live;
};

type Changing<TDeps> = {
  readonly changes?: true;
  /** Returns a reason to refuse the text, another text to use instead, or nothing. */
  check(ctx: Checked<TDeps>): Verdict | Promise<Verdict>;
};

type Refusing<TDeps> = {
  /**
   * With `false`, it never changes a text, so the guards after it run at the same time instead of
   * waiting for it. Its `check` can then only refuse.
   */
  readonly changes: false;
  check(ctx: Checked<TDeps>): Refusal | Promise<Refusal>;
};

/** What the `guard` function of a kit takes. */
export type GuardOptions<TDeps, TKey extends keyof TDeps> = Rule<TDeps, TKey> &
  (Changing<Pick<TDeps, TKey>> | Refusing<Pick<TDeps, TKey>>);

/**
 * A rule for the text that goes in and out of an agent. Create one with the
 * `guard` function of a kit, or use one that is built in, such as {@link pii}.
 */
export type Guard<TDeps, TKey extends keyof TDeps> = GuardOptions<TDeps, TKey>;

/**
 * Guards in their order. One that can change a text runs before those after it,
 * which get what it made of the text. Neighbors with `changes: false` run at
 * the same time.
 */
export type Guards<TDeps> = readonly Guard<TDeps, keyof TDeps>[];

export function protect<TDeps, TKey extends keyof TDeps>(
  opts: GuardOptions<TDeps, TKey>,
): Guard<TDeps, TKey> {
  return opts;
}

/** The guards of one run. */
export type Fence = {
  /** Whether any guard looks at this side. */
  readonly has: (on: Side) => boolean;
  /** Whether every guard on the output can check it in pieces. */
  readonly live: boolean;
  /** Begins to check one text in pieces. */
  readonly sieve: () => Sieve;
  /** Returns the messages with the texts of people checked. */
  readonly input: (messages: readonly Message[]) => Promise<readonly Message[]>;
  /** Returns what the model wrote, checked, with what tools of its provider returned. */
  readonly output: (blocks: readonly Block[]) => Promise<readonly Block[]>;
  /** The same, but the texts have been checked in pieces. */
  readonly rest: (blocks: readonly Block[]) => Promise<readonly Block[]>;
  /** Returns what a tool returned, checked. */
  readonly result: (block: ResultBlock) => Promise<ResultBlock>;
};

// Most agents have no guards, and must not pay for them.
const open: Fence = {
  has: () => false,
  live: false,
  sieve: () => sift([], async (_guards, { text }) => text),
  input: async (messages) => messages,
  output: async (blocks) => blocks,
  rest: async (blocks) => blocks,
  result: async (block) => block,
};

/**
 * Puts guards around one run. The checks reject with a `GuardError` when one
 * blocks.
 *
 * @param guards - The guards of an agent.
 * @param deps - All dependencies of the agent.
 * @param scope - The run.
 * @returns The checks for each side.
 */
export function fence(guards: Guards<Bag>, deps: Bag, scope: Scope): Fence {
  if (guards.length === 0) {
    return open;
  }
  const pass = checker(deps, scope);
  function sided(on: Side): Guards<Bag> {
    return guards.filter((guard) => guard.on.includes(on));
  }
  const sides = { input: sided('input'), output: sided('output'), result: sided('result') };
  async function check(on: Side, text: string): Promise<string> {
    return pass(sides[on], { on, text, before: '' });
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
  // The model has read it already, so a guard that blocks it ends the run.
  async function finding(block: HostedResult): Promise<HostedResult> {
    const text = typeof block.data === 'string' ? block.data : JSON.stringify(block.data);
    const next = await check('result', text);
    const { meta: _meta, ...rest } = block;
    return next === text ? block : { ...rest, data: next, edited: true };
  }
  // All at once, because an answer can have dozens. A changed address would lead
  // elsewhere, so a source that a guard changes is left out.
  async function sources(blocks: readonly Block[]): Promise<readonly Block[]> {
    const lines = blocks.flatMap((block) =>
      block.type === 'source'
        ? [[block.title, block.url].join(' ').replaceAll(/\s+/gu, ' ').trim()]
        : [],
    );
    if (lines.length === 0) {
      return blocks;
    }
    const text = await check('output', lines.join('\n'));
    const next = text.split('\n');
    const kept = lines.map((line, at) => next.length === lines.length && next[at] === line);
    return blocks.filter((block) => block.type !== 'source' || kept.shift() === true);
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
  async function findings(blocks: readonly Block[]): Promise<readonly Block[]> {
    return Promise.all(
      blocks.map(async (block) => (block.type === 'result' ? finding(block) : block)),
    );
  }
  const res: Fence = {
    has: (on) => sides[on].length > 0,
    live: sides.output.length > 0 && sides.output.every(({ live }) => live !== undefined),
    sieve: () => sift(sides.output, pass),
    input: async (messages) => Promise.all(messages.map(async (message) => person(message))),
    output: async (blocks) => sources(await texts('output', await findings(blocks))),
    rest: async (blocks) => sources(await findings(blocks)),
    result: async (block) => {
      const text = typeof block.data === 'string' ? block.data : JSON.stringify(block.data);
      const next = await check('result', text);
      return next === text ? block : { ...block, data: next };
    },
  };
  return res;
}

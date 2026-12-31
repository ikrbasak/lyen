import type { CallBlock, ResultBlock } from '#src/agent/message';
import { pick } from '#src/agent/setup';
import type { Setup } from '#src/agent/setup';
import { item } from '#src/run/item';
import { nest } from '#src/run/nest';
import type { Scope } from '#src/run/scope';
import { reason } from '#src/tool/exec';
import type { Bag, Unit } from '#src/tool/exec';
import type { In, Schema } from '#src/tool/schema';

/** A call of a tool, as a hook sees it. */
export type ToolCall<TInput = unknown> = {
  /** The id that the model gave. */
  readonly id: string;
  /** The key the tool is registered under. */
  readonly name: string;
  readonly input: TInput;
};

/** What both hooks of an agent get. `input` is what the agent was asked. */
export type HookSetup<TDeps> = {
  readonly call: ToolCall;
  /** The run, for a guard that you call yourself. */
  readonly scope: Scope;
  /** Whether the call is for this tool. If so, `call.input` has the type of its input. */
  readonly is: <TTool extends { readonly id: string; readonly input: Schema }>(
    tool: TTool,
    call: ToolCall,
  ) => call is ToolCall<In<TTool['input']>>;
} & Setup<TDeps>;

/**
 * Code that runs around each tool call of an agent, also around calls of other
 * agents and workflows, tools of skills, and tools that Lyen adds, such as
 * `skill` and `toolbox`. Calls that those agents make have their own hooks.
 *
 * The order is: `before`, validation of what it returned, approval, the cache,
 * the tool with all its tries, `after`, and the guards for results. A finished
 * hook does not run again when the run goes on after a pause. After a crash it
 * can, if the crash came before its result was saved, so make writes to other
 * systems repeatable, for example with `call.id` as the key.
 *
 * @example
 * ```ts
 * const support = agent({
 *   ...rest,
 *   tools: { refund },
 *   needs: ["audit"],
 *   hooks: {
 *     before: ({ call, is }) =>
 *       is(refund, call) && call.input.amount > 100 ? { block: "Ask a person" } : undefined,
 *     after: async ({ call, result, deps }) => {
 *       await deps.audit.add(call, result);
 *     },
 *   },
 * });
 * ```
 */
export type Hooks<TDeps> = {
  /**
   * Runs before a call whose input is valid. Returns another input, a reason
   * for the model why the call must not run, or nothing. If it throws, the tool
   * does not run, and the model reads the error.
   */
  before?(at: HookSetup<TDeps>): Changed | Promise<Changed>;
  /**
   * Runs once a call has ended, also when it failed, was blocked or declined.
   * Returns what the model gets instead, or nothing. Files of the result are
   * then left out, unless it returns them too. If it throws, the model reads the
   * error instead of the result.
   */
  after?(
    at: { readonly result: Pick<ResultBlock, 'data' | 'files' | 'failed'> } & HookSetup<TDeps>,
  ): Seen | Promise<Seen>;
};

type Changed = { readonly input: unknown } | { readonly block: string } | undefined;
type Seen = Pick<ResultBlock, 'data' | 'files'> | undefined;

/** The hooks of one run. */
export type Bound = {
  readonly hooks: Hooks<Bag>;
  readonly ctx: Setup<Bag>;
};

/**
 * Prepares the hooks of an agent for one run.
 *
 * @param hooks - The hooks.
 * @param needs - The dependencies they may see.
 * @param ctx - What the agent's functions get, with all its deps.
 * @returns What {@link hooked} needs.
 */
export function bind(hooks: Hooks<Bag>, needs: readonly string[], ctx: Setup<Bag>): Bound {
  return { hooks, ctx: { ...ctx, deps: pick(ctx.deps, needs) } };
}

// Wraps the progress of a call, so that a hook that finished does not run again.
type Kept = {
  readonly hooked: true;
  readonly input: unknown;
  readonly state?: unknown;
  readonly result?: ResultBlock;
};

export function iskept(state: unknown): state is Kept {
  return typeof state === 'object' && state !== null && 'hooked' in state;
}

type Work = (call: CallBlock, scope: Scope) => Promise<ResultBlock>;

type Job = {
  readonly bound: Bound | undefined;
  /** The tool, unless the model may not call it. */
  readonly tool: Unit | undefined;
  readonly call: CallBlock;
  readonly scope: Scope;
};

function setup({ ctx }: Bound, { tool, scope }: Job, call: ToolCall): HookSetup<Bag> {
  function is<TTool extends { readonly id: string; readonly input: Schema }>(
    other: TTool,
    at: ToolCall,
  ): at is ToolCall<In<TTool['input']>> {
    const same: unknown = other;
    return same === tool && at === call;
  }
  return { ...ctx, signal: scope.signal, scope, call, is };
}

function failed({ id, name }: CallBlock, data: string): ResultBlock {
  return { type: 'result', id, name, data, failed: true };
}

// Whoever streams the run sees a blocked call like one that failed.
function blocked({ call, scope }: Job, why: string): ResultBlock {
  const { id, name, input } = call;
  const path = [...scope.path, name];
  scope.log.warn({ tool: name, run: scope.id, reason: why }, 'Hook blocked');
  scope.emit?.({ type: 'start', input, call: id, path });
  scope.emit?.({ type: 'fail', error: why, call: id, path });
  return failed(call, why);
}

// Returns the input to use, or the result of a call that must not run.
async function first(job: Job): Promise<ResultBlock | { readonly input: unknown }> {
  const { bound, tool, call, scope } = job;
  const { id, name, input } = call;
  if (!bound?.hooks.before || !tool) {
    return { input };
  }
  try {
    const { issues } = await tool.input['~standard'].validate(input);
    // The tool rejects it as well, and says why.
    const res = issues
      ? undefined
      : await bound.hooks.before(setup(bound, job, { id, name, input }));
    if (res && 'block' in res) {
      return blocked(job, res.block);
    }
    return res ?? { input };
  } catch (error) {
    scope.signal.throwIfAborted();
    return blocked(job, reason(error));
  }
}

async function last(job: Job, input: unknown, result: ResultBlock): Promise<ResultBlock> {
  const { bound, call, scope } = job;
  if (!bound?.hooks.after) {
    return result;
  }
  const { id, name } = call;
  const { files, ...plain } = result;
  const { data, failed: bad } = plain;
  try {
    const at = setup(bound, job, { id, name, input });
    const res = await bound.hooks.after({
      ...at,
      result: { data, failed: bad, ...(files && { files }) },
    });
    if (!res) {
      return result;
    }
    return { ...plain, data: res.data ?? 'Done', ...(res.files && { files: res.files }) };
  } catch (error) {
    scope.signal.throwIfAborted();
    scope.log.error({ tool: name, run: scope.id, err: error }, 'Hook failed');
    // It says that the tool ran, or the model would only call it again.
    return failed(call, `The call of "${name}" has ended, but a hook failed: ${reason(error)}`);
  }
}

/**
 * Runs a call with the hooks of the agent around it.
 *
 * @param job - The hooks, the call and its scope.
 * @param work - Runs the call. It must reject only when it is paused or aborted.
 * @returns The result for the model.
 */
export async function hooked(job: Job, work: Work): Promise<ResultBlock> {
  const { bound, call, scope } = job;
  const { state, answer } = scope;
  const old = iskept(state) ? state : undefined;
  if (!bound && !old) {
    return work(call, scope);
  }
  if (old?.result) {
    return last(job, old.input, old.result);
  }
  const begun = old ?? (await first(job));
  if ('type' in begun) {
    return last(job, call.input, begun);
  }
  const { input } = begun;
  const inner = old ? old.state : state;
  if (!old && bound?.hooks.before) {
    await scope.save?.({ hooked: true, input, state: inner } satisfies Kept);
  }
  const saved = inner === undefined && !answer ? undefined : { state: inner };
  const result = await nest(
    scope,
    saved,
    (next): Kept => ({ hooked: true, input, state: next }),
    async (own) => work({ ...call, input }, own),
  );
  if (bound?.hooks.after) {
    await scope.save?.({ hooked: true, input, result: item(result) } satisfies Kept);
  }
  return last(job, input, result);
}

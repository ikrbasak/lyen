import { newid } from '#src/run/id';
import { prompt } from '#src/agent/prompt';
import {
  ContextError,
  DeclinedError,
  GuardError,
  LimitError,
  NotFoundError,
  SuspendedError,
  ValidationError,
} from '#src/run/error';
import { pause } from '#src/tool/pause';
import { parse } from '#src/tool/schema';
import type { Schema } from '#src/tool/schema';
import { nest } from '#src/run/nest';
import { details, wait } from '#src/run/scope';
import type { Scope } from '#src/run/scope';
import { within } from '#src/service/trace';
import type { Tool } from '#src/tool/tool';

/** Dependencies by key, once the types no longer matter. */
export type Bag = Readonly<Record<string, unknown>>;

/** Any tool, once its types no longer matter. */
export type Unit = Tool<Bag, string, Schema, unknown>;

export type Job = {
  readonly name: string;
  readonly tool: Unit;
  readonly deps: Bag;
  readonly input: unknown;
  readonly scope: Scope;
};

export function find(tools: Readonly<Record<string, Unit>>, name: string): Unit {
  // A model can make up any name, including one like `constructor`.
  const tool = Object.hasOwn(tools, name) ? tools[name] : undefined;
  if (!tool) {
    throw new NotFoundError('tool', name);
  }
  return tool;
}

// Wraps the progress of a tool that needs approval. Saying whether the approval
// is still open keeps an answer to the tool's own question from approving it.
type Gate = {
  readonly approved: boolean;
  readonly state?: unknown;
};

export function isgate(state: unknown): state is Gate {
  return typeof state === 'object' && state !== null && 'approved' in state;
}

function own({ tool, deps }: Pick<Job, 'tool' | 'deps'>): Bag {
  return Object.fromEntries(tool.needs.map((key) => [key, deps[key]]));
}

async function race(work: Promise<unknown>, signal: AbortSignal): Promise<unknown> {
  const { promise, reject } = Promise.withResolvers<never>();
  function stop(): void {
    reject(signal.reason);
  }
  signal.addEventListener('abort', stop, { once: true });
  try {
    return await Promise.race([work, promise]);
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

async function once({ tool, deps, scope }: Job, input: unknown): Promise<unknown> {
  const mine = own({ tool, deps });
  if (tool.timeout === undefined) {
    return tool.run({ input, deps: mine, scope });
  }
  const signal = AbortSignal.any([scope.signal, AbortSignal.timeout(tool.timeout)]);
  return race(tool.run({ input, deps: mine, scope: { ...scope, signal } }), signal);
}

// Whether the same would only happen again. Providers mark such errors, for example a wrong key.
export function hopeless(error: unknown): boolean {
  return (
    error instanceof ValidationError ||
    error instanceof LimitError ||
    error instanceof ContextError ||
    error instanceof GuardError ||
    (error instanceof Error && 'isRetryable' in error && error.isRetryable === false)
  );
}

export function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function final(error: unknown, scope: Scope): boolean {
  return error instanceof SuspendedError || hopeless(error) || scope.signal.aborted;
}

async function attempt(job: Job, input: unknown): Promise<unknown> {
  const { max, delay = 0 } = job.tool.retry ?? { max: 0 };
  let { state, answer } = job.scope;
  // A retry goes on from the last saved progress, so it repeats only what failed.
  async function save(next: unknown): Promise<void> {
    state = next;
    answer = undefined;
    await job.scope.save?.(next);
  }
  for (let tries = 0; ; tries += 1) {
    try {
      return await once({ ...job, scope: { ...job.scope, state, answer, save } }, input);
    } catch (error) {
      if (tries >= max || final(error, job.scope)) {
        throw error;
      }
      job.scope.log.warn(
        { tool: job.tool.id, run: job.scope.id, err: error },
        'Tool failed, retrying',
      );
      await wait(pause(error, delay), job.scope.signal);
    }
  }
}

// A cache only saves time, so a failing one must not fail the run.
async function soft(work: Promise<unknown>, { tool, scope }: Job): Promise<unknown> {
  try {
    return await work;
  } catch (error) {
    scope.log.warn({ tool: tool.id, run: scope.id, err: error }, 'Cache failed');
    return undefined;
  }
}

// Wrapped, so that a result of `undefined` counts as kept.
function iskept(item: unknown): item is { readonly value?: unknown } {
  return typeof item === 'object' && item !== null;
}

async function cached(job: Job, input: unknown): Promise<unknown> {
  const { tool, scope } = job;
  const { cache } = scope;
  if (!tool.cache || !cache) {
    return attempt(job, input);
  }
  const key = `tool/${tool.id}/${tool.cache.key({ input, deps: own(job) })}`;
  const old = await soft(cache.get(key), job);
  if (iskept(old)) {
    scope.log.debug({ tool: tool.id, run: scope.id }, 'Tool result was cached');
    return old.value;
  }
  const value = await attempt(job, input);
  await soft(cache.set(key, { value }, tool.cache.ttl), job);
  return value;
}

async function gate(job: Job, input: unknown): Promise<Gate | undefined> {
  const { tool, scope } = job;
  const { state, answer, id } = scope;
  if (isgate(state) && state.approved) {
    return state;
  }
  if (isgate(state) && answer) {
    if (answer.value !== true) {
      throw new DeclinedError(tool.id);
    }
    return { approved: true };
  }
  const fresh = state === undefined || isgate(state);
  const ctx = { input, deps: own(job), run: details(scope), signal: scope.signal };
  if (fresh && (await tool.approve(ctx))) {
    const { id: key, name, description } = tool;
    const question = { type: 'approval', tool: key, name, description, input: job.input };
    throw new SuspendedError({ id, question, state: { approved: false } satisfies Gate });
  }
  return undefined;
}

async function steps(job: Job): Promise<unknown> {
  job.scope.signal.throwIfAborted();
  const input = await parse(job.tool.input, job.input, job.tool.id);
  const open = await gate(job, input);
  if (!open) {
    return cached(job, input);
  }
  const saved = open.state === undefined ? undefined : { state: open.state };
  return nest(
    job.scope,
    saved,
    (state): Gate => ({ approved: true, state }),
    async (scope) => cached({ ...job, scope }, input),
  );
}

type Ended = { readonly error: unknown; readonly call: string; readonly path: readonly string[] };

// Tells everyone that a tool failed or is waiting.
function ended({ tool, scope }: Job, { error, call, path }: Ended): void {
  const { id: run, log, span } = scope;
  if (error instanceof SuspendedError) {
    span?.end({ suspended: true });
    log.info({ tool: tool.id, run }, 'Tool is waiting');
    return;
  }
  span?.fail(error);
  scope.emit?.({ type: 'fail', error: reason(error), call, path });
  log.error({ tool: tool.id, run, err: error }, 'Tool failed');
}

/**
 * Runs any tool the way an app does: validated, traced, retried and with only
 * its own deps.
 *
 * @param job - The tool, its input, and the run it is part of.
 * @returns What the tool returns.
 */
export async function exec(job: Job): Promise<unknown> {
  const { tool, input, scope: outer } = job;
  const { id: run, log, tags, call = newid() } = outer;
  const path = [...outer.path, job.name];
  const data = { path: path.join('.') };
  const kind = tool.input === prompt ? 'agent' : 'tool';
  const more = { parent: outer.span, data, tags };
  const span = outer.trace?.start({ name: tool.id, kind, input, run, ...more });
  outer.emit?.({ type: 'start', input, call, path });
  log.debug({ tool: tool.id, run }, 'Tool started');
  try {
    const scope = { ...outer, call: undefined, path, span: span ?? outer.span };
    const res = await within(span, async () => steps({ ...job, scope }));
    span?.end({}, res);
    outer.emit?.({ type: 'end', data: res, call, path });
    log.debug({ tool: tool.id, run }, 'Tool finished');
    return res;
  } catch (error) {
    ended({ ...job, scope: { ...outer, span } }, { error, call, path });
    throw error;
  }
}

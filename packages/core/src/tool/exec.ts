import {
  DeclinedError,
  GuardError,
  LimitError,
  NotFoundError,
  SuspendedError,
  ValidationError,
} from '#src/run/error';
import { parse } from '#src/tool/schema';
import type { Schema } from '#src/tool/schema';
import { nest } from '#src/run/nest';
import { details, wait } from '#src/run/scope';
import type { Scope } from '#src/run/scope';
import type { Tool } from '#src/tool/tool';

/** Dependencies by key, once their types no longer matter. */
export type Bag = Readonly<Record<string, unknown>>;

/** Any tool, once its types no longer matter. */
export type Unit = Tool<Bag, string, Schema, unknown>;

export interface Job {
  readonly name: string;
  readonly tool: Unit;
  readonly deps: Bag;
  readonly input: unknown;
  readonly scope: Scope;
}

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
interface Gate {
  readonly approved: boolean;
  readonly state?: unknown;
}

function isgate(state: unknown): state is Gate {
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

// Providers mark errors that would only happen again, such as a wrong key.
function hopeless(error: unknown): boolean {
  return error instanceof Error && 'isRetryable' in error && error.isRetryable === false;
}

function final(error: unknown, scope: Scope): boolean {
  return (
    error instanceof SuspendedError ||
    error instanceof ValidationError ||
    error instanceof LimitError ||
    error instanceof GuardError ||
    hopeless(error) ||
    scope.signal.aborted
  );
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
      await wait(delay, job.scope.signal);
    }
  }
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
    return attempt(job, input);
  }
  const saved = open.state === undefined ? undefined : { state: open.state };
  return nest(
    job.scope,
    saved,
    (state): Gate => ({ approved: true, state }),
    async (scope) => attempt({ ...job, scope }, input),
  );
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
  const { id: run, log } = outer;
  const path = [...outer.path, job.name];
  const data = { path: path.join('.') };
  const span = outer.trace?.start({ name: tool.id, kind: 'tool', run, parent: outer.span, data });
  outer.emit?.({ type: 'start', input, path });
  log.debug({ tool: tool.id, run }, 'Tool started');
  try {
    const res = await steps({ ...job, scope: { ...outer, path, span: span ?? outer.span } });
    span?.end();
    outer.emit?.({ type: 'end', data: res, path });
    log.debug({ tool: tool.id, run }, 'Tool finished');
    return res;
  } catch (error) {
    if (error instanceof SuspendedError) {
      span?.end({ suspended: true });
      log.info({ tool: tool.id, run }, 'Tool is waiting');
    } else {
      span?.fail(error);
      log.error({ tool: tool.id, run, err: error }, 'Tool failed');
    }
    throw error;
  }
}

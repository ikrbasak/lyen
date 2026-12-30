import { DeclinedError, NotFoundError, SuspendedError, ValidationError } from '#src/run/error';
import { parse } from '#src/tool/schema';
import type { Schema } from '#src/tool/schema';
import { wait } from '#src/run/scope';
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

// A tool that needs approval wraps the progress of the tool itself.
interface Approved {
  readonly approved: true;
  readonly state: unknown;
}

function isapproved(state: unknown): state is Approved {
  return typeof state === 'object' && state !== null && 'approved' in state;
}

function approve({ tool, input, scope }: Job): Scope {
  if (isapproved(scope.state)) {
    return { ...scope, state: scope.state.state };
  }
  if (!scope.answer) {
    const question = { type: 'approval', tool: tool.id, input };
    throw new SuspendedError({ id: scope.id, question, state: undefined });
  }
  if (scope.answer.value !== true) {
    throw new DeclinedError(tool.id);
  }
  return { ...scope, answer: undefined };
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
  const own = Object.fromEntries(tool.needs.map((key) => [key, deps[key]]));
  if (tool.timeout === undefined) {
    return tool.run({ input, deps: own, scope });
  }
  const signal = AbortSignal.any([scope.signal, AbortSignal.timeout(tool.timeout)]);
  return race(tool.run({ input, deps: own, scope: { ...scope, signal } }), signal);
}

function final(error: unknown, scope: Scope): boolean {
  return (
    error instanceof SuspendedError || error instanceof ValidationError || scope.signal.aborted
  );
}

async function attempt(job: Job, input: unknown): Promise<unknown> {
  const { max, delay = 0 } = job.tool.retry ?? { max: 0 };
  for (let tries = 0; ; tries += 1) {
    try {
      return await once(job, input);
    } catch (error) {
      if (tries >= max || final(error, job.scope)) {
        throw error;
      }
      job.scope.log.warn({ tool: job.tool.id, run: job.scope.id, error }, 'Tool failed, retrying');
      await wait(delay, job.scope.signal);
    }
  }
}

async function steps(job: Job): Promise<unknown> {
  job.scope.signal.throwIfAborted();
  const input = await parse(job.tool.input, job.input, job.tool.id);
  if (job.tool.approve !== true) {
    return attempt(job, input);
  }
  const { save, ...rest } = approve(job);
  async function keep(state: unknown): Promise<void> {
    await save?.({ approved: true, state });
  }
  const scope: Scope = { ...rest, save: keep };
  try {
    return await attempt({ ...job, scope }, input);
  } catch (error) {
    if (error instanceof SuspendedError) {
      const { id, question, state, until } = error;
      throw new SuspendedError({ id, question, state: { approved: true, state }, until });
    }
    throw error;
  }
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
      log.error({ tool: tool.id, run, error }, 'Tool failed');
    }
    throw error;
  }
}

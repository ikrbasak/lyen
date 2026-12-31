import { randomUUIDv7 } from 'node:crypto';
import { DeclinedError, SuspendedError } from '@lyen/core';
import type { Stream } from '@lyen/core';
import type { ServerContext } from '@modelcontextprotocol/server';
import { check, clean } from '#src/serve/input';
import type { Bag, Desk, Unit } from '#src/serve/desk';

// The SDK gave this field its name.
const meta = '_meta';

/** An error whose message is meant for the client. */
export class PublicError extends Error {
  override readonly name = 'PublicError';
}

/** One call of a tool, under the name it has in the app. */
export type Job = {
  readonly name: string;
  readonly tool: Unit;
  readonly input: Bag;
  readonly ctx: ServerContext;
};

type Pause<TPause> = (error: SuspendedError) => Promise<TPause | undefined>;

/** Something to do with a run. */
type Work<TPause> = {
  readonly id: string;
  readonly run: () => Promise<unknown>;
  /** What to do when the run waits. Fails by default. */
  readonly pause?: Pause<TPause> | undefined;
};

/** What a run returned, or what to send while it waits. */
export type Outcome<TPause> = { readonly data: unknown } | { readonly pause: TPause };

/**
 * Describes a run that waits.
 *
 * @param id - The run.
 * @returns What the caller learns of it.
 */
export function waiting(id: string): PublicError {
  return new PublicError(`This waits for approval. Run ${id}`);
}

// Turns the error of a run into one that a client may see. The real one goes to
// the log, because it can hold secrets.
function hide({ opts }: Desk, name: string, id: string, error: unknown): PublicError {
  if (error instanceof SuspendedError) {
    opts.log.info({ run: error.id, tool: name }, 'A run of an MCP client waits for an answer');
    return waiting(error.id);
  }
  opts.log.error({ err: error, run: id, tool: name }, 'A run of an MCP client failed');
  if (error instanceof DeclinedError) {
    return new PublicError('This was declined');
  }
  return new PublicError(opts.explain?.(error) ?? `The tool failed. Run ${id}`);
}

// Tells the client that something happens. What happens is not its business.
async function report(
  { opts: { progress } }: Desk,
  stream: Stream<unknown>,
  { mcpReq }: ServerContext,
  progressToken: string | number,
): Promise<unknown> {
  let count = 0;
  for await (const event of stream) {
    const message = progress?.(event);
    const wanted = progress ? message !== undefined : !['text', 'reasoning'].includes(event.type);
    if (wanted) {
      count += 1;
      const params = { progressToken, progress: count, ...(message !== undefined && { message }) };
      // A client that has gone away also ends the run, through the signal.
      await Promise.allSettled([mcpReq.notify({ method: 'notifications/progress', params })]);
    }
  }
  return stream.result;
}

/**
 * Does something with a run, and gives back what a model may see of its result.
 *
 * @param desk - The server, and whom it answers.
 * @param job - The call.
 * @param work - What to do.
 * @returns The result, or what `pause` returned.
 */
export async function guarded<TPause = never>(
  desk: Desk,
  job: Job,
  work: Work<TPause>,
): Promise<Outcome<TPause>> {
  const { name, tool } = job;
  try {
    const data = await work.run();
    return { data: tool.show ? tool.show(data) : data };
  } catch (error) {
    const res = error instanceof SuspendedError ? await work.pause?.(error) : undefined;
    if (res !== undefined) {
      return { pause: res };
    }
    throw hide(desk, name, work.id, error);
  }
}

/**
 * Checks the input and runs a tool for a client.
 *
 * @param desk - The server, and whom it answers.
 * @param job - The call.
 * @param pause - What to do when the run waits. Fails by default.
 * @returns The result, or what `pause` returned.
 */
export async function perform<TPause = never>(
  desk: Desk,
  job: Job,
  pause?: Pause<TPause>,
): Promise<Outcome<TPause>> {
  const { name, tool, ctx } = job;
  const input = clean(tool, job.input);
  const wrong = await check(tool, input);
  if (wrong !== undefined) {
    throw new PublicError(wrong);
  }
  const id = randomUUIDv7();
  const { app, context } = desk;
  const opts = { id, context, signal: ctx.mcpReq.signal };
  const token = ctx.mcpReq[meta]?.progressToken;
  const run = async (): Promise<unknown> =>
    token === undefined
      ? app.run(name, input, opts)
      : report(desk, app.stream(name, input, opts), ctx, token);
  return guarded(desk, job, { id, run, pause });
}

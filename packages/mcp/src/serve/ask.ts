import type { RunInfo, Store, SuspendedError } from '@lyen/core';
import { acceptedContent, inputRequired, inputResponse } from '@modelcontextprotocol/server';
import type { InputRequiredResult } from '@modelcontextprotocol/server';
import { isbag } from '#src/serve/desk';
import type { Desk } from '#src/serve/desk';
import type { AskOptions, Form } from '#src/serve/options';
import { PublicError, guarded, waiting } from '#src/serve/run';
import type { Job, Outcome } from '#src/serve/run';
import { asks, digest, formof, isapproval, sealer } from '#src/serve/ticket';
import type { Ticket } from '#src/serve/ticket';

const old = 'This question can no longer be answered. Call the tool again without an answer';

/** Asks the caller of one call, and takes the answer. */
export type Asker = {
  /** Asks what a run waits for, if the caller may answer that. */
  readonly pause: (error: SuspendedError) => Promise<InputRequiredResult | undefined>;
  /** Goes on with a run that has its answer. */
  readonly resume: (state: string) => Promise<Outcome<InputRequiredResult>>;
};

// Nobody else can answer the run meanwhile, so what is checked stays true.
async function alone<TData>(store: Store, run: string, work: () => Promise<TData>): Promise<TData> {
  const lock = `mcp/${run}`;
  if (!(await store.add(lock, Date.now()))) {
    throw new PublicError(old);
  }
  try {
    return await work();
  } finally {
    await store.delete(lock);
  }
}

function questions(desk: Desk, ask: AskOptions<string>, job: Job): Asker {
  const { app, opts, caller, context } = desk;
  const { log, id: server } = opts;
  const { name, input, ctx } = job;
  const seal = sealer(ask, digest([server, name, caller, input]));

  async function waits(run: string): Promise<RunInfo | undefined> {
    const all = await app.runs();
    return all.find(({ id, status }) => id === run && status === 'paused');
  }

  async function send(run: string, form: Form): Promise<InputRequiredResult | undefined> {
    const info = await waits(run);
    if (!info) {
      return undefined;
    }
    const ticket = { run, time: info.time, asked: digest(info.question) };
    const { message, schema } = form;
    return inputRequired({
      inputRequests: { answer: inputRequired.elicit({ message, requestedSchema: schema }) },
      requestState: await seal.mint(ticket, ctx),
    });
  }

  async function open(state: string): Promise<Ticket> {
    try {
      return await seal.verify(state, ctx);
    } catch (error) {
      log.warn({ err: error, tool: name }, 'An MCP client sent a state that is not valid');
      throw new PublicError(old);
    }
  }

  async function pause({ id, question }: SuspendedError): Promise<InputRequiredResult | undefined> {
    const form = asks(ctx) ? formof({ tool: name, question }, ask) : undefined;
    return form && send(id, form);
  }

  async function answer({ run, time, asked }: Ticket): Promise<Outcome<InputRequiredResult>> {
    const info = await waits(run);
    const form = info && formof({ tool: name, question: info.question }, ask);
    const same = info?.name === name && info.time === time && digest(info.question) === asked;
    if (!form || !same) {
      throw new PublicError(old);
    }
    const { inputResponses, signal } = ctx.mcpReq;
    const view = inputResponse(inputResponses, 'answer');
    const action = view.kind === 'elicit' ? view.action : 'cancel';
    const refused = action === 'decline' && isapproval(info.question);
    if (action !== 'accept' && !refused) {
      throw waiting(run);
    }
    const content = refused
      ? { approve: false }
      : await acceptedContent(inputResponses, 'answer', form.schema);
    if (!isbag(content)) {
      const again = await send(run, form);
      if (!again) {
        throw new PublicError(old);
      }
      return { pause: again };
    }
    const value = form.field === undefined ? content : content[form.field];
    const go = async (): Promise<unknown> => app.resume(name, run, value, { signal, context });
    return guarded(desk, job, { id: run, run: go, pause });
  }

  return {
    pause,
    resume: async (state): Promise<Outcome<InputRequiredResult>> => {
      const ticket = await open(state);
      return alone(ask.store, ticket.run, async () => answer(ticket));
    },
  };
}

/**
 * Prepares the questions of one call. An answer counts only for the same server,
 * tool, input and caller, for some minutes, and only while the run still waits
 * with the same question. That is also why it cannot be used twice.
 *
 * @param desk - The server, and whom it answers.
 * @param job - The call.
 * @returns It asks and goes on, or `undefined` if the caller of this tool is never asked.
 */
export function asker(desk: Desk, job: Job): Asker | undefined {
  const { ask } = desk.opts;
  return ask && ask.tools.includes(job.name) ? questions(desk, ask, job) : undefined;
}

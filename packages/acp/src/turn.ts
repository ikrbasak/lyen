import { randomUUIDv7 } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { BusyError, FailedError, NotFoundError, StoppedError, SuspendedError } from '@lyen/core';
import type { Book, Entry } from '#src/book';
import { wordsof } from '#src/content';
import type { Said } from '#src/content';
import { isdata, text } from '#src/data';
import type { Data } from '#src/data';
import { FaultError } from '#src/fault';
import type { Runner, Session, Settings } from '#src/options';
import type { Peer } from '#src/peer';
import { screen } from '#src/show';
import type { Screen } from '#src/show';

const cfg = { pause: 20, stop: 3000, tries: 100, title: 80 } as const;

/** All that the parts of one server share. */
export type Desk = {
  readonly app: Runner;
  /** The key of the agent. */
  readonly agent: string;
  readonly opts: Settings & Required<Pick<Settings, 'files' | 'max'>>;
  readonly context: ((session: Session) => unknown) | undefined;
};

/** A session that the editor has open. */
export type Open = {
  readonly desk: Desk;
  readonly peer: Peer;
  readonly book: Book;
  readonly session: Session;
  /** Stops what it works on, if it does. */
  turn?: AbortController | undefined;
};

/** Why a turn ended, in the words of the protocol. */
export type Stop = 'end_turn' | 'max_tokens' | 'refusal' | 'cancelled';

// Does something with a run that a worker may just be letting go of.
async function patient(work: () => Promise<void>): Promise<void> {
  for (let tries = 0; ; tries += 1) {
    try {
      await work();
      return;
    } catch (error) {
      if (!(error instanceof BusyError) || tries >= cfg.tries) {
        throw error;
      }
      await setTimeout(cfg.pause);
    }
  }
}

// Stops a run, if it still goes on.
export async function halt({ app }: Desk, run: string): Promise<void> {
  try {
    await app.stop(run);
  } catch (error) {
    if (!(error instanceof NotFoundError)) {
      throw error;
    }
  }
}

// Stops a run of an editor that went away. If its process is gone too, this can take until a lease
// ends. The run is stopped then, and nobody need wait for that.
export async function leave(desk: Desk, run: string): Promise<void> {
  await Promise.race([halt(desk, run), setTimeout(cfg.stop, undefined, { ref: false })]);
}

const choices = [
  { optionId: 'allow', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
];

// Asks the person to approve a tool. Only a clear yes counts as one. `undefined` ends the turn.
async function permit(
  { desk, peer, session }: Open,
  question: Data,
  view: Screen,
  signal: AbortSignal,
): Promise<boolean | undefined> {
  const { input, name, description } = question;
  const shown = view.known(input) ?? { toolCallId: randomUUIDv7() };
  const title = `${String(name)}: ${String(description)}`;
  const toolCall = { title, ...shown, status: 'pending', rawInput: input };
  const params = { sessionId: session.id, toolCall, options: choices };
  try {
    const answer = await peer.ask('session/request_permission', params, signal);
    const outcome = isdata(answer) ? answer.outcome : undefined;
    return text(outcome, 'outcome') === 'cancelled'
      ? undefined
      : text(outcome, 'outcome') === 'selected' && text(outcome, 'optionId') === 'allow';
  } catch (error) {
    signal.throwIfAborted();
    desk.opts.log.warn({ err: error }, 'An editor could not ask for permission');
    return false;
  }
}

// What the person reads of a question.
export function asked(question: unknown): string {
  if (typeof question === 'string') {
    return question;
  }
  const words = text(question, 'text') ?? text(question, 'message');
  return words ?? JSON.stringify(question) ?? '';
}

// Gives a run the answer that it waits for. Returns whether it still did.
async function reply({ desk }: Open, { run, question }: Entry, words: string): Promise<boolean> {
  const { app, opts } = desk;
  if (!question || run === undefined) {
    return false;
  }
  const value = opts.answer ? opts.answer(question.value, words) : words;
  try {
    await patient(async () => app.answer(run, value));
    return true;
  } catch (error) {
    if (error instanceof NotFoundError) {
      return false;
    }
    throw error;
  }
}

// Hands a message to the workers, as the answer that a run waits for or as a new run.
async function hand(open: Open, said: Said): Promise<string> {
  const { desk, book, session } = open;
  const { app, agent } = desk;
  const words = wordsof(said);
  const time = Date.now();
  const old = (await book.get(session.id)) ?? { cwd: session.cwd, time };
  const { cwd, title = words.trim().slice(0, cfg.title) } = old;
  if (old.run !== undefined && (await reply(open, old, words))) {
    await book.set(session.id, { cwd, title, time, run: old.run });
    return old.run;
  }
  const context = await desk.context?.(session);
  const run = randomUUIDv7();
  // Saved first, so that a run is never forgotten.
  await book.set(session.id, { cwd, title, time, run });
  const input = { messages: [{ role: 'user', content: said }], ...book.talk(session.id) };
  await app.queue(agent, input, {
    id: run,
    // The person sees that it failed, and decides.
    retry: { max: 0 },
    ...(isdata(context) && { context }),
  });
  return run;
}

/** What a run that stopped for now leads to. */
type Next = { readonly stop: Stop } | { readonly question: unknown };

const reasons = new Map<unknown, Stop>([
  ['length', 'max_tokens'],
  ['filter', 'refusal'],
]);

// Shows a run until it ends or asks something.
async function watch({ desk }: Open, run: string, view: Screen): Promise<Next> {
  const { app, agent, opts } = desk;
  const stream = app.follow(agent, run);
  for await (const event of stream) {
    view.add(event);
  }
  try {
    const res: unknown = await stream.result;
    const words = text(res, 'text');
    if (!view.spoke() && words !== undefined) {
      view.say(words);
    }
    return { stop: reasons.get(isdata(res) ? res.reason : undefined) ?? 'end_turn' };
  } catch (error) {
    if (error instanceof SuspendedError) {
      return { question: error.question };
    }
    if (error instanceof StoppedError) {
      return { stop: 'cancelled' };
    }
    const why = error instanceof FailedError ? error.message : String(error);
    opts.log.error({ run, err: error }, 'A request of an editor failed');
    throw new FaultError('internal', opts.explain?.(why) ?? 'The agent failed');
  }
}

// Keeps a question for the next message, because the editor has no place for one.
async function keep({ book, session }: Open, question: unknown): Promise<void> {
  const entry = await book.get(session.id);
  if (entry) {
    await book.set(session.id, { ...entry, question: { value: question } });
  }
}

// Asks what a run wants to know. Returns why the turn ends, or nothing if the run goes on.
async function pose(
  open: Open,
  {
    run,
    question,
    view,
  }: { readonly run: string; readonly question: unknown; readonly view: Screen },
  signal: AbortSignal,
): Promise<Stop | undefined> {
  const { desk } = open;
  if (!isdata(question) || question.type !== 'approval') {
    view.say(asked(question));
    await keep(open, question);
    return 'end_turn';
  }
  const answer = await permit(open, question, view, signal);
  if (answer === undefined) {
    await halt(desk, run);
    return 'cancelled';
  }
  await patient(async () => desk.app.answer(run, answer));
  return undefined;
}

async function follow(open: Open, run: string, signal: AbortSignal): Promise<Stop> {
  const { desk, session, peer } = open;
  function update(change: Data): void {
    peer.notify('session/update', { sessionId: session.id, update: change });
  }
  const view = screen({ look: desk.opts.look, update }, run);
  try {
    for (;;) {
      const next = await watch(open, run, view);
      const stop = 'stop' in next ? next.stop : await pose(open, { run, view, ...next }, signal);
      if (stop) {
        return stop;
      }
    }
  } finally {
    view.close();
  }
}

// Forgets a run that ended. One that waits for an answer stays.
async function settle({ book, session }: Open, run: string): Promise<void> {
  const entry = await book.get(session.id);
  if (entry?.run === run && !entry.question) {
    const { cwd, title } = entry;
    await book.set(session.id, { cwd, time: Date.now(), ...(title !== undefined && { title }) });
  }
}

// Answers one message of the person.
export async function turn(open: Open, said: Said, signal: AbortSignal): Promise<Stop> {
  const { desk } = open;
  const run = await hand(open, said);
  const stops: Promise<void>[] = [];
  function stop(): void {
    stops.push(halt(desk, run));
  }
  signal.addEventListener('abort', stop, { once: true });
  try {
    if (signal.aborted) {
      stop();
    }
    return await follow(open, run, signal);
  } catch (error) {
    if (!signal.aborted) {
      throw error;
    }
    return 'cancelled';
  } finally {
    signal.removeEventListener('abort', stop);
    // The editor must not hear that it is over while tools still work.
    const ends = await Promise.allSettled(stops);
    const errors = ends.filter((end) => end.status === 'rejected');
    if (errors.length > 0) {
      desk.opts.log.error({ run, errors }, 'A run could not be stopped');
    }
    await settle(open, run);
  }
}

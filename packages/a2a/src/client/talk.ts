import { randomUUIDv7 } from 'node:crypto';
import { MovedError } from '@lyen/core';
import { anything, moveof, questionof } from '#src/client/ask';
import type { Move } from '#src/client/ask';
import type { Library } from '#src/client/card';
import { ConnectionError, RemoteError } from '#src/client/error';
import { fits, send, settle } from '#src/client/follow';
import type { Live, Peer } from '#src/client/follow';
import type { ClientOptions, SendContext } from '#src/client/options';
import { resultof, textof } from '#src/client/result';
import type { Result } from '#src/client/result';
import { call } from '#src/client/rpc';
import type { Snap } from '#src/client/track';
import type { Data } from '#src/data';
import { codes, isover } from '#src/wire';

const cfg = { rounds: 20, cancel: 5000, words: 1000 } as const;

async function direct<TData>(work: () => Promise<TData>): Promise<TData> {
  return work();
}

// Tells the agent that nobody waits for the task any more. It is no reason to fail if that does
// not work.
async function cancel({ opts, known }: Omit<Peer, 'signal'>, task: string): Promise<void> {
  const { log, id } = opts;
  const signal = AbortSignal.timeout(cfg.cancel);
  try {
    await call(opts, known.to, { method: 'CancelTask', params: { id: task }, signal });
  } catch (error) {
    log.warn({ agent: id, task, err: error }, 'A task of an A2A agent could not be canceled');
  }
}

// Whether the task of the agent is of no use any more. A run that goes on in another process still
// needs it, and so does one that is tried again.
function useless(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted === true) {
    return !(signal.reason instanceof MovedError);
  }
  return error instanceof ConnectionError && !error.isRetryable;
}

function end({ opts }: Peer, snap: Snap): Result {
  const { state, content, said, task, context } = snap;
  const { id } = opts;
  if (state !== 'completed') {
    const words = textof(said).slice(0, cfg.words);
    const why = words === '' ? '' : `: ${words}`;
    throw new RemoteError(id, `The task of the agent "${id}" was ${state}${why}`, { state });
  }
  // Some agents make nothing, and only say something at the end.
  return resultof({
    content: content.length > 0 ? content : said,
    ...(context !== undefined && { context }),
    ...(task !== undefined && { task }),
  });
}

/** One request, with all that it may need again. */
type Talk = {
  readonly peer: Peer;
  readonly step: NonNullable<SendContext['step']>;
  readonly ask: SendContext['ask'];
  /** The open connection, if this process has one. */
  live?: Live | undefined;
};

type Saved = { readonly snap?: Snap; readonly problem?: string };

// Sends the first message. The agent can begin to work before it says under which id, so a request
// that is given up is still waited for, and then canceled.
async function begin(chat: Talk, message: Data): Promise<Snap> {
  const { peer } = chat;
  const { signal } = peer;
  signal?.throwIfAborted();
  const cut = new AbortController();
  const sent = send({ ...peer, signal: cut.signal }, message);
  const now = { taken: false };
  const gone = Promise.withResolvers<never>();
  async function late(): Promise<void> {
    const [taken] = await Promise.allSettled([sent]);
    cut.abort();
    const snap = taken.status === 'fulfilled' ? taken.value.snap : undefined;
    if (snap?.task !== undefined && !isover(snap.state) && useless(undefined, signal)) {
      await cancel(peer, snap.task);
    }
  }
  signal?.addEventListener(
    'abort',
    () => {
      if (now.taken) {
        cut.abort(signal.reason);
        return;
      }
      void late();
      gone.reject(signal.reason);
    },
    { once: true },
  );
  const { snap, live } = await Promise.race([sent, gone.promise]);
  now.taken = true;
  chat.live = live;
  return snap;
}

async function wait(chat: Talk, task: string, old?: string): Promise<Snap> {
  const { peer, live } = chat;
  chat.live = undefined;
  try {
    return await settle(peer, { task, live, old });
  } catch (error) {
    if (useless(error, peer.signal)) {
      await cancel(peer, task);
    }
    peer.signal?.throwIfAborted();
    throw error;
  }
}

// Sends an answer. One that the agent does not take is asked for again.
async function answer(chat: Talk, task: string, message: Data): Promise<Saved> {
  const { peer } = chat;
  try {
    const { snap, live } = await send(peer, message);
    chat.live = live;
    return { snap };
  } catch (error) {
    if (useless(error, peer.signal)) {
      await cancel(peer, task);
    }
    if (!(error instanceof RemoteError)) {
      throw error;
    }
    if (error.code === codes.params) {
      return { problem: error.message };
    }
    if (error.code === codes.unsupported) {
      // Someone else was faster, or the message came before.
      return {};
    }
    throw error;
  }
}

async function pose({ peer, step, ask }: Talk, snap: Snap, problem?: string): Promise<Move> {
  const { id } = peer.opts;
  if (!ask) {
    await step(async () => cancel(peer, snap.task ?? ''));
    throw new RemoteError(id, `The agent "${id}" asks something, which this request cannot do`);
  }
  const move = moveof(snap, await ask(questionof(id, snap, problem), anything));
  return move.do === 'ask' ? pose({ peer, step, ask }, snap, move.problem) : move;
}

// Answers a question, and returns the mark that is no longer news.
async function reply(chat: Talk, snap: Snap): Promise<Saved & { readonly old?: string }> {
  const { peer, step } = chat;
  const { task = '', context, mark } = snap;
  const last: { problem?: string } = {};
  for (let round = 0; round < cfg.rounds; round += 1) {
    const move = await pose(chat, snap, last.problem);
    if (move.do === 'cancel') {
      await step(async () => cancel(peer, task));
      return { snap: { ...snap, state: 'canceled' } };
    }
    if (move.do !== 'send') {
      return {};
    }
    const messageId = await step(async () => randomUUIDv7());
    const message = { messageId, role: 'ROLE_USER', parts: move.parts };
    const place = { taskId: task, ...(context !== undefined && { contextId: context }) };
    const res = await step(async () => answer(chat, task, { ...message, ...place }));
    if (res.problem === undefined) {
      return { ...res, ...(mark !== undefined && { old: mark }) };
    }
    last.problem = res.problem;
  }
  await step(async () => cancel(peer, task));
  throw new RemoteError(peer.opts.id, 'The agent took none of the answers');
}

// Each request and each answer is a step, so a run that goes on after a crash finds the task again
// instead of beginning a second one.
async function converse(chat: Talk, message: Data): Promise<Result> {
  const { peer, step } = chat;
  let snap = await step(async () => begin(chat, message));
  const { task } = snap;
  const last: { old?: string | undefined } = {};
  for (let round = 0; round < cfg.rounds; round += 1) {
    if (task !== undefined && !fits(snap, last.old)) {
      const { old } = last;
      snap = await step(async () => wait(chat, task, old));
    }
    if (task === undefined || isover(snap.state)) {
      return end(peer, snap);
    }
    const next = await reply(chat, snap);
    last.old = next.old;
    snap = next.snap ?? { ...snap, state: 'working' };
  }
  await step(async () => cancel(peer, task ?? ''));
  throw new RemoteError(peer.opts.id, 'The agent asks too many questions');
}

export async function talk(
  opts: ClientOptions,
  read: Library,
  prompt: string,
  ctx: SendContext,
): Promise<Result> {
  const { signal, emit, step = direct, ask, context } = ctx;
  const known = await read(signal);
  const last = { update: '' };
  const peer: Peer = {
    opts,
    known,
    signal,
    emit: (update) => {
      // Looking at a task again and again says the same each time.
      const same = update.state !== undefined && last.update === JSON.stringify(update);
      if (!same) {
        last.update = JSON.stringify(update);
        emit?.(update);
      }
    },
  };
  const messageId = await step(async () => randomUUIDv7());
  const message = { messageId, role: 'ROLE_USER', parts: [{ text: prompt }] };
  const chat: Talk = { peer, step, ask };
  try {
    return await converse(chat, {
      ...message,
      ...(context !== undefined && { contextId: context }),
    });
  } finally {
    await chat.live?.events.return();
  }
}

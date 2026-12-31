import { createBell } from '#src/bell';
import type { Bell } from '#src/bell';
import type { Box } from '#src/bridge/box';
import type { Desk } from '#src/bridge/desk';
import { intake } from '#src/bridge/intake';
import type { Message } from '#src/bridge/intake';
import { questions } from '#src/bridge/question';
import { userof } from '#src/bridge/route';
import { resting, show } from '#src/bridge/show';
import type { Work } from '#src/bridge/show';
import { note, textsof } from '#src/bridge/track';

type LaneOptions = {
  readonly desk: Desk;
  readonly box: Box;
  readonly thread: string;
  readonly signal: AbortSignal;
  readonly tries: number;
};

/** Looks after one conversation, while something happens in it. */
export type Lane = {
  /** Tells it what is saved now. */
  readonly tell: (keys: readonly string[]) => void;
  readonly known: ReadonlySet<string>;
  /** When to look again, if a run waits for a person. Nothing if all is answered. */
  readonly done: Promise<number | undefined>;
};

type Now = { news: boolean; error?: unknown };

function begin(opts: LaneOptions): Work {
  return {
    ...opts,
    known: new Set(),
    questions: questions(opts.desk, opts.thread, opts.signal),
    open: new Map(),
    lost: new Map(),
    answered: new Set(),
    tracks: new Map(),
    shown: new Map(),
    pens: new Map(),
  };
}

// Notes what the conversation tells, for the one who shows it.
async function hear(
  { desk, thread, tracks }: Work,
  { arrival }: Message,
  { ring, signal }: Pick<Bell, 'ring'> & { readonly signal: AbortSignal },
): Promise<void> {
  const begun = new Set<string>();
  const talking = { thread, user: userof(desk, arrival) };
  for await (const heard of desk.app.listen(desk.agent, talking, { signal })) {
    const track = note(tracks, heard);
    // People see the first words at once, and the rest from time to time.
    const first = !begun.has(track.run) && textsof(track).length > 0;
    if (track.ended || track.paused || first) {
      begun.add(track.run);
      ring();
    }
  }
}

// Does what there is to do now. Returns whether it is done, and when to look again.
async function step(
  work: Work,
  now: Now,
  listen: (first: Message) => void,
): Promise<{ readonly rest: number | undefined } | undefined> {
  const { open, signal } = work;
  signal.throwIfAborted();
  if (now.error !== undefined) {
    throw new Error('The conversation cannot be heard', { cause: now.error });
  }
  if (now.news) {
    now.news = false;
    await intake(work);
  }
  const [first] = open.values();
  if (first) {
    listen(first);
  }
  await show(work);
  const rest = open.size === 0 ? undefined : resting(work);
  return !now.news && (open.size === 0 || rest !== undefined) ? { rest } : undefined;
}

async function run(work: Work, now: Now, bell: Bell): Promise<number | undefined> {
  const left = new AbortController();
  const signal = AbortSignal.any([work.signal, left.signal]);
  const ear = { on: false };
  async function listen(first: Message): Promise<void> {
    if (ear.on) {
      return;
    }
    ear.on = true;
    try {
      await hear(work, first, { ring: bell.ring, signal });
    } catch (error) {
      now.error = error;
      bell.ring();
    }
  }
  try {
    for (;;) {
      const done = await step(work, now, (first) => {
        void listen(first);
      });
      if (done) {
        return done.rest;
      }
      await bell.wait(work.desk.platform.pace);
    }
  } finally {
    left.abort();
  }
}

/**
 * Gives messages to the agent and writes what it answers, until nothing is left to do or a person
 * has to answer.
 *
 * @param opts - The conversation. This process must hold its lease.
 * @returns How to reach it, and when it is done.
 */
export function createLane(opts: LaneOptions): Lane {
  const bell = createBell();
  const now: Now = { news: true };
  const work = begin(opts);
  opts.signal.addEventListener('abort', bell.ring, { once: true });
  const res: Lane = {
    known: work.known,
    done: run(work, now, bell),
    tell: (keys) => {
      if (keys.some((key) => !work.known.has(key))) {
        now.news = true;
        bell.ring();
      }
    },
  };
  return res;
}

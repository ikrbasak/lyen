import { apologize, tolerate } from '#src/bridge/intake';
import type { Message, Room } from '#src/bridge/intake';
import { createPen } from '#src/bridge/pen';
import type { Pen } from '#src/bridge/pen';
import { userof } from '#src/bridge/route';
import { asks, note, textsof } from '#src/bridge/track';
import type { Track } from '#src/bridge/track';

const cfg = { last: 5, settle: 5000, rest: { least: 5000, most: 3_600_000 } } as const;

/** All that is known of a conversation while someone looks after it. */
export type Work = Room & {
  readonly tracks: Map<string, Track>;
  /** The last pause that people were told of, for each run. */
  readonly shown: Map<string, number>;
  readonly pens: Map<string, Pen>;
};

function minesof({ open }: Work, { ids }: Track): readonly Message[] {
  return [...ids].flatMap((id) => open.get(id) ?? []);
}

function penof({ desk, signal, pens, thread }: Work, { run }: Track, { place }: Message): Pen {
  const pen = pens.get(run) ?? createPen(desk, { id: run, thread, place, signal });
  pens.set(run, pen);
  return pen;
}

// Reads once more what a run wrote. After a crash of a worker, what was heard live can hold parts
// of an answer that was given up.
async function settled(work: Work, track: Track, { arrival }: Message): Promise<readonly string[]> {
  const { desk, thread, signal } = work;
  const late = AbortSignal.timeout(cfg.settle);
  const talking = { thread, user: userof(desk, arrival) };
  const opts = { last: cfg.last, signal: AbortSignal.any([signal, late]) };
  const tracks = new Map<string, Track>();
  for await (const heard of desk.app.listen(desk.agent, talking, opts)) {
    const now = note(tracks, heard);
    if (now.run === track.run && (now.paused || now.ended)) {
      return textsof(now);
    }
  }
  signal.throwIfAborted();
  return textsof(track);
}

async function ask(work: Work, track: Track, first: Message): Promise<void> {
  const { shown, answered } = work;
  const { paused, run } = track;
  if (!paused || shown.get(run) === paused.time || answered.has(paused.time)) {
    return;
  }
  const texts = await settled(work, track, first);
  await tolerate(work, async () => penof(work, track, first).show(() => texts, { whole: true }));
  if (asks(paused)) {
    const own = minesof(work, track).map(({ arrival }) => arrival.author.id);
    const { question, time: pause } = paused;
    const { place } = first;
    await tolerate(work, async () => work.questions.show({ run, pause, question, own, place }));
  }
  shown.set(run, paused.time);
}

async function end(work: Work, track: Track, error: string | undefined): Promise<void> {
  const { desk, box, open, thread } = work;
  const all = minesof(work, track);
  const [first] = all;
  if (!first) {
    return;
  }
  const { run } = track;
  const texts =
    error === undefined
      ? await settled(work, track, first)
      : [...textsof(track), desk.words.failed];
  if (error !== undefined) {
    desk.log.error({ thread, run, error }, 'A run of a chat failed');
  }
  const pen = penof(work, track, first);
  await tolerate(work, async () => pen.show(() => texts, { whole: true }));
  await tolerate(work, async () => work.questions.close(run));
  for (const item of all) {
    await box.finish(item);
    open.delete(item.arrival.id);
  }
  // Last, because without it the answer would be written again.
  await pen.drop();
}

// Brings the chat in step with what was heard.
export async function show(work: Work): Promise<void> {
  const { tracks, lost, open } = work;
  for (const track of tracks.values()) {
    const [first] = minesof(work, track);
    if (first && track.ended) {
      await end(work, track, track.ended.error);
    } else if (first && track.paused) {
      await ask(work, track, first);
    } else if (first) {
      const pen = penof(work, track, first);
      await tolerate(work, async () => pen.show(() => textsof(track), { whole: false }));
    }
  }
  for (const [id, until] of lost) {
    const item = open.get(id);
    if (!item || [...tracks.values()].some(({ ids }) => ids.has(id))) {
      lost.delete(id);
    } else if (until <= Date.now()) {
      work.desk.log.warn({ thread: work.thread }, 'The answer to a message was not found');
      await apologize(work, item);
    }
  }
}

// When to look again, if a run waits. Someone may answer it elsewhere, which is soon if at all.
export function resting({ tracks, shown, answered }: Work): number | undefined {
  const { least, most } = cfg.rest;
  for (const { run, paused, ended } of tracks.values()) {
    const waits = paused && !answered.has(paused.time);
    if (waits === true && !ended && shown.get(run) === paused.time) {
      const now = Date.now();
      const delay = Math.min(Math.max(now - paused.time, least), most);
      return Math.min(now + delay, Math.max(paused.until ?? Infinity, now + least));
    }
  }
  return undefined;
}

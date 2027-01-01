import type { Sound, Speaker } from '@lyen/core';
import { aborted, queue } from '#src/queue';
import type { Queue } from '#src/queue';

// How many sentences are made into sound before they are needed. With more, an interruption would
// waste more.
const cfg = { ahead: 2 } as const;

/** A piece of sound, in the order to play them. */
export type Piece = {
  /** The text that begins with this piece. Empty if it goes on with what the last one began. */
  readonly text: string;
} & Sound;

type Work = { readonly speaker: Speaker; readonly signal: AbortSignal };

async function record(job: Queue<Piece>, text: string, { speaker, signal }: Work): Promise<void> {
  let left = text;
  try {
    for await (const sound of speaker.speak(text, signal)) {
      job.push({ ...sound, text: left });
      left = '';
    }
    job.end();
  } catch (error) {
    job.end(error);
  }
}

// Makes sound of texts, in their order. The next ones are made while one is played.
export async function* ahead(texts: AsyncIterable<string>, work: Work): AsyncGenerator<Piece> {
  const over = aborted(work.signal);
  const jobs = queue<Queue<Piece>>(over);
  const room = queue<true>(over);
  for (let at = 0; at <= cfg.ahead; at += 1) {
    room.push(true);
  }

  async function fill(): Promise<void> {
    try {
      for await (const text of texts) {
        await room.items.next();
        const job = queue<Piece>(over);
        jobs.push(job);
        void record(job, text, work);
      }
      jobs.end();
    } catch (error) {
      jobs.end(error);
    }
  }

  void fill();
  for await (const job of jobs.items) {
    yield* job.items;
    room.push(true);
  }
}

import type { Piece } from '#src/ahead';
import type { LivePart } from '#src/live';

const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });

/** A piece of sound that may be played. */
export type Sip = {
  readonly piece: Piece;
  readonly ms: number;
  /** When it begins to play, once it does. */
  from?: number;
};

type Waiting = {
  readonly sound: Extract<LivePart, { type: 'sound' }>;
  /** How much text came before it. */
  readonly at: number;
};

/** One answer of the model. */
export type Take = {
  text: string;
  /** How much of the text the agent has let through. */
  passed: number;
  /** How much of the text was given out with the sound. */
  told: number;
  ms: number;
  done: boolean;
  waiting: Waiting[];
  readonly sips: Sip[];
};

/**
 * Begins an answer.
 *
 * @returns An answer without anything in it.
 */
export function begin(): Take {
  return { text: '', passed: 0, told: 0, ms: 0, done: false, waiting: [], sips: [] };
}

/**
 * Adds a part to an answer. Its sound waits.
 *
 * @param take - The answer.
 * @param part - What the model gave.
 */
export function note(take: Take, part: LivePart): void {
  if (part.type === 'sound') {
    take.ms += part.ms;
    take.waiting.push({ sound: part, at: take.text.length });
  } else if (part.type === 'text') {
    take.text += part.text;
  } else if (part.type === 'finish') {
    take.done = true;
  }
}

/**
 * Takes the next piece of sound whose text was let through. That is known once the text after it
 * is, because the sound can be a bit ahead.
 *
 * @param take - The answer.
 * @returns The sound with its text, if there is one.
 */
export function pour(take: Take): Sip | undefined {
  const { waiting, passed, text, done } = take;
  const [next] = waiting;
  const all = done && passed > 0 && passed === text.length;
  if (!next || (passed <= next.at && !all)) {
    return undefined;
  }
  waiting.shift();
  const end = all && waiting.length === 0 ? text.length : next.at;
  const { data, media, ms } = next.sound;
  const sip: Sip = { piece: { data, media, text: text.slice(take.told, end) }, ms };
  take.told = end;
  take.sips.push(sip);
  return sip;
}

// How long a piece has played.
function played({ from, ms }: Sip, now: number): number {
  return from === undefined ? 0 : Math.min(Math.max(now - from, 0), ms);
}

/**
 * Says what the person has heard of an answer. The text has no times, so it is taken to be as far
 * as the sound is. Words that are not whole do not count.
 *
 * @param take - The answer.
 * @returns The text.
 */
export function heardof(take: Take): string {
  const { sips, text, ms, done, passed } = take;
  const now = performance.now();
  const time = sips.reduce((sum, sip) => sum + played(sip, now), 0);
  const said = text.slice(0, passed);
  if (done && time >= ms) {
    return said;
  }
  const end = ms === 0 ? 0 : (said.length * time) / ms;
  let got = '';
  for (const { segment } of segmenter.segment(said)) {
    if (got.length + segment.length > end) {
      break;
    }
    got += segment;
  }
  return got;
}

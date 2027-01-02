import type { Piece } from '#src/ahead';
import type { LivePart } from '#src/live';
import { segments } from '#src/segments';

/** A piece of sound that may be played. */
export type Sip = {
  readonly piece: Piece;
  readonly ms: number;
  /** Where its words end in the answer, if that is known. */
  readonly end?: number | undefined;
  /** When it begins to play, once it does. */
  from?: number;
};

type Waiting = {
  readonly sound: Extract<LivePart, { type: 'sound' }>;
  /** How much text came before it. */
  readonly at: number;
  /** Where its own words end, if it says what they are. */
  readonly end?: number;
};

/** One answer of the model. */
export type Take = {
  text: string;
  /** How much of the text the agent has let through. */
  passed: number;
  /** How much of the text was given out with the sound. */
  told: number;
  /** How much of the text there is sound for, if the sound says what its words are. */
  made: number;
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
  return { text: '', passed: 0, told: 0, made: 0, ms: 0, done: false, waiting: [], sips: [] };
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
    take.made += part.text?.length ?? 0;
    take.waiting.push({
      sound: part,
      at: take.text.length,
      ...(part.text !== undefined && { end: take.made }),
    });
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
  const ready = next?.end === undefined ? all || passed > (next?.at ?? passed) : passed >= next.end;
  if (!next || !ready) {
    return undefined;
  }
  waiting.shift();
  const end = next.end ?? (all && waiting.length === 0 ? text.length : next.at);
  const { data, media, ms } = next.sound;
  const sip: Sip = { piece: { data, media, text: text.slice(take.told, end) }, ms, end: next.end };
  take.told = end;
  take.sips.push(sip);
  return sip;
}

// How long a piece has played.
function played({ from, ms }: Sip, now: number): number {
  return from === undefined ? 0 : Math.min(Math.max(now - from, 0), ms);
}

// How much of the text was heard, when it is known what each sound says.
function exactly(sips: readonly Sip[], now: number): number {
  let at = 0;
  for (const [end = 0, same] of Map.groupBy(sips, (sip) => sip.end)) {
    const all = same.reduce((sum, { ms }) => sum + ms, 0);
    const time = same.reduce((sum, sip) => sum + played(sip, now), 0);
    if (time < all) {
      return at + ((end - at) * time) / all;
    }
    at = end;
  }
  return at;
}

/**
 * Says what the person has heard of an answer. Inside of a sentence, or of the whole answer if its
 * sound does not say what its words are, the text is taken to be as far as the sound is. Words that are not whole do not count.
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
  const even = ms === 0 ? 0 : (said.length * time) / ms;
  const end = take.made > 0 ? exactly(sips, now) : even;
  let got = '';
  for (const { segment } of segments(said, 'word')) {
    if (got.length + segment.length > end) {
      break;
    }
    got += segment;
  }
  return got;
}

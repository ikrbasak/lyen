import type { Check } from '#src/guard/check';
import type { Guard, Guards } from '#src/guard/guard';
import type { Bag } from '#src/tool/exec';

/** How a guard cuts a text that is still being written. */
export type Live = { readonly size: number } | ((text: string) => number);

/** Checks one text in pieces. */
export type Sieve = {
  /** Takes more of the text, and returns what may be shown now. */
  readonly push: (text: string) => Promise<string>;
  /** Takes the last part, and checks all that is left. */
  readonly end: (text: string) => Promise<string>;
};

// The end of a sentence or line. Some languages have no space after a sentence.
const ends = /[.!?…]["'”’)\]]*\s|[。！？]|\n/gu;

function place(live: Live | undefined, text: string): number {
  if (typeof live === 'function') {
    const at = Math.floor(live(text));
    return Math.min(text.length, Math.max(0, at));
  }
  const { size = Infinity } = live ?? {};
  if (text.length < size) {
    return 0;
  }
  let at = 0;
  for (const { index, 0: end } of text.matchAll(ends)) {
    at = index + end.length;
  }
  return at < size ? 0 : at;
}

// A place that suits one guard may be wrong for another, so all must agree on it.
function cut(guards: Guards<Bag>, text: string): number {
  let at = text.length;
  for (let last = -1; last !== at && at > 0;) {
    last = at;
    for (const { live } of guards) {
      at = place(live, text.slice(0, at));
    }
  }
  return at;
}

// Guards that get the same text. Each step has its own idea of what is still
// open, because a change of the step before can move the places to cut.
function step(guards: Guards<Bag>, check: Check): Sieve {
  let open = '';
  let before = '';
  async function pass(count: number): Promise<string> {
    const piece = open.slice(0, count);
    if (piece === '') {
      return '';
    }
    open = open.slice(count);
    const text = await check(guards, { on: 'output', text: piece, before });
    before += text;
    return text;
  }
  const res: Sieve = {
    push: async (text) => {
      open += text;
      return pass(cut(guards, open));
    },
    end: async (text) => {
      open += text;
      return pass(open.length);
    },
  };
  return res;
}

// Guards that only refuse share a step with their neighbors, and run at the same time.
function group(guards: Guards<Bag>): readonly Guards<Bag>[] {
  const res: Guard<Bag, string>[][] = [];
  let shared = false;
  for (const guard of guards) {
    const alone = guard.changes !== false;
    const last = res.at(-1);
    if (last && shared && !alone) {
      last.push(guard);
    } else {
      res.push([guard]);
    }
    shared = !alone;
  }
  return res;
}

/**
 * Prepares guards to check a text while it is written. Nothing is returned
 * before all of them have let it through.
 *
 * @param guards - The guards on the output, which must all have `live`.
 * @param check - Checks one piece.
 * @returns Takes the text as it comes.
 */
export function sift(guards: Guards<Bag>, check: Check): Sieve {
  const steps = group(guards).map((list) => step(list, check));
  const res: Sieve = {
    push: async (text) => {
      let now = text;
      for (const { push } of steps) {
        now = await push(now);
      }
      return now;
    },
    end: async (text) => {
      let now = text;
      for (const { end } of steps) {
        now = await end(now);
      }
      return now;
    },
  };
  return res;
}

// `least` keeps "Yes." from being a request of its own, and `most` is well below what speech models
// take at once.
const cfg = { least: 12, most: 600 } as const;

const segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' });
const sound = /[\p{L}\p{N}]/u;

// Whether there is anything to say, and enough of it.
function ready(text: string, least: number): boolean {
  return text.length >= least && sound.test(text);
}

type Cut = { readonly whole: readonly string[]; readonly rest: string };

// A sentence is over once the next one begins: what ends with "3." may go on with "5".
function cut(text: string): Cut {
  const whole: string[] = [];
  let open = '';
  for (const { segment } of segmenter.segment(text)) {
    if (ready(open, cfg.least)) {
      whole.push(open);
      open = '';
    }
    open += segment;
  }
  while (open.length > cfg.most) {
    const at = open.lastIndexOf(' ', cfg.most) + 1;
    const size = at === 0 ? cfg.most : at;
    whole.push(open.slice(0, size));
    open = open.slice(size);
  }
  return { whole, rest: open };
}

// Cuts a text into sentences while it is written. Nothing is lost: together they are the text.
// `undefined` means that what follows is another text.
export async function* sentences(
  pieces: AsyncIterable<string | undefined>,
): AsyncGenerator<string> {
  let open = '';
  for await (const piece of pieces) {
    if (piece === undefined) {
      if (ready(open, 1)) {
        yield open;
        open = '';
      }
    } else {
      const { whole, rest } = cut(open + piece);
      open = rest;
      yield* whole;
    }
  }
  if (ready(open, 1)) {
    yield open;
  }
}

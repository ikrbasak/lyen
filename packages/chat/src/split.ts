const cfg = { info: 20, close: '\n```', least: 0.5 } as const;

// The line that opened a block of code, if a text ends inside of one.
function openof(text: string): string {
  let open = '';
  for (const line of text.split('\n')) {
    if (/^ {0,3}```/u.test(line)) {
      open = open === '' ? line.trim().slice(0, cfg.info) : '';
    }
  }
  return open;
}

function whole(text: string): string {
  return openof(text) === '' ? text : text + cfg.close;
}

// Where to cut a text that is too long: after a paragraph, a line, a word, or anywhere.
function cutof(text: string, room: number): number {
  const least = room * cfg.least;
  const part = text.slice(0, room);
  for (const end of ['\n\n', '\n', ' ']) {
    const at = part.lastIndexOf(end);
    if (at > least) {
      return at + end.length;
    }
  }
  // Not between the two halves of an emoji.
  return /[\uD800-\uDBFF]$/u.test(part) ? room - 1 : room;
}

/**
 * Splits a text into messages. A block of code that is cut ends in one message and begins again in
 * the next. A longer version of the same text gives the same messages, besides the last ones.
 *
 * @param text - In Markdown.
 * @param limit - The most letters in one message.
 * @returns The messages, none if there is nothing to say.
 */
export function split(text: string, limit: number): readonly string[] {
  const res: string[] = [];
  let rest = text.trim();
  let open = '';
  while (rest !== '') {
    const head = open === '' ? '' : `${open}\n`;
    const all = whole(head + rest);
    if (all.length <= limit) {
      res.push(all);
      break;
    }
    const cut = cutof(rest, limit - head.length - cfg.close.length);
    const piece = head + rest.slice(0, cut).trimEnd();
    open = openof(piece);
    res.push(whole(piece));
    rest = open === '' ? rest.slice(cut).trimStart() : rest.slice(cut);
  }
  return res;
}

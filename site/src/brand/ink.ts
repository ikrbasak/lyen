// A word in a socket is white on the page and dark on the piece. Each has a dark copy above the piece,
// which is cut to where the piece is, so the color changes exactly at its edge.

const cfg = {
  words: '[data-slot]:not(:empty)',
  /** The round corner of the piece, as a part of its width. The same as `--round`. */
  round: 0.375,
} as const;

/** A place on the page or in the window. */
export type Area = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;

/**
 * Puts a dark copy on each word. It is not there for a screen reader, or for a selection.
 *
 * @returns The copies.
 */
export function inks(): readonly HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(cfg.words)].map((one) => {
    const copy = document.createElement('span');
    copy.className = 'ink';
    copy.ariaHidden = 'true';
    copy.textContent = one.textContent.trim();
    one.append(copy);
    return copy;
  });
}

/**
 * Cuts a copy to the part that lies on the piece.
 *
 * @param own - Where the copy is.
 * @param piece - Where the piece is, measured from the same corner.
 * @returns A value for `clip-path`.
 */
export function cut(own: Area, piece: Area): string {
  const top = piece.top - own.top;
  const left = piece.left - own.left;
  const right = own.width - left - piece.width;
  const bottom = own.height - top - piece.height;
  return `inset(${top}px ${right}px ${bottom}px ${left}px round 0 0 0 ${piece.width * cfg.round}px)`;
}

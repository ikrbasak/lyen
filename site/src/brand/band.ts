// Where the squares of the end are: a band of them, and the large piece in it. The screen and the last
// page of the print share it.

const cfg = {
  /** How many squares fit into the shorter side of the window. Each pair is for a wide and a tall one. */
  grid: { wide: 104, tall: 78 },
  /** Where the band begins, as a part of the height. */
  top: { wide: 0.66, tall: 0.5 },
  /** The piece, as a part of the height of a wide window, or of the width of a tall one. */
  piece: { wide: 0.25, tall: 0.42 },
  /** The same as in the mark: the gap as a part of the piece, and its corner, which is `--round`. */
  gap: 0.125,
  round: 0.375,
  /** How large a square is, as a part of its place. */
  size: { dim: 0.14, band: 0.3, wave: 0.64, rose: 0.6, light: 0.34 },
  wave: { across: 8, down: 3.2 },
  half: 0.5,
} as const;

/** A place, from the top left. */
export type Spot = { readonly left: number; readonly top: number };
/** A square: its middle, and its size. */
export type Square = Spot & { readonly size: number };
/** One of the large piece, and where it is in it, from 0 to 1. */
export type Part = Square & { readonly across: number; readonly down: number };
/** All squares of the end: small dots above the band, the band, and the piece in it. */
export type Plan = {
  readonly step: number;
  readonly dim: readonly Square[];
  readonly band: readonly Square[];
  readonly piece: readonly Part[];
};
// From 0 to 1 and back.
function wave(angle: number): number {
  return cfg.half + cfg.half * Math.sin(angle);
}

// Whether a place is outside of the round corner at the bottom left of a box, seen from that corner.
function isCut(right: number, up: number, round: number): boolean {
  return right < round && up < round && Math.hypot(round - right, round - up) > round;
}

/**
 * Puts the squares of the end in their places.
 *
 * @param width - How wide the window or the sheet of paper is.
 * @param height - How high it is.
 * @param own - How far apart two squares are, if not as on a screen.
 * @returns The squares.
 */
export function plan(width: number, height: number, own?: number): Plan {
  const shape = width > height ? 'wide' : 'tall';
  const step = own ?? Math.min(width, height) / cfg.grid[shape];
  const [wide, high] = [Math.ceil(width / step), Math.ceil(height / step)];
  const top = Math.round(high * cfg.top[shape]);
  const side = Math.round((shape === 'wide' ? high : wide) * cfg.piece[shape]);
  const gap = Math.round(side * cfg.gap);
  const list: { dim: Square[]; band: Square[]; piece: Part[] } = { dim: [], band: [], piece: [] };
  for (let index = 0; index < wide * high; index += 1) {
    const [left, down] = [(index % wide) + cfg.half, Math.floor(index / wide) + cfg.half];
    const [right, up] = [left - wide + side, top + side - down];
    const put = (size: number): Square => ({ left: left * step, top: down * step, size });
    if (down < top) {
      list.dim.push(put(step * cfg.size.dim));
    } else if (right > 0 && up > 0 && !isCut(right, up, side * cfg.round)) {
      const size = cfg.size.rose + (cfg.size.light * (right + up)) / (side + side);
      list.piece.push({ ...put(step * size), across: right / side, down: 1 - up / side });
    } else if (right < -gap || up < -gap || isCut(right + gap, up + gap, side * cfg.round + gap)) {
      const angle = (left / wide) * cfg.wave.across;
      const light = wave(angle - ((down - top) / (high - top)) * cfg.wave.down);
      list.band.push(put(step * (cfg.size.band + cfg.size.wave * light)));
    }
  }
  return { step, ...list };
}

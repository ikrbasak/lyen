// The cover and the last page of the printed guide: the same squares as on the screen, as shapes and not as
// pixels, so that they are sharp on each printer. They fade out towards the title.

import { plan } from '#src/brand/band';
import type { Square as Middle } from '#src/brand/band';
import { cover, soft } from '#src/brand/field';
import { mark } from '#src/mark';

const cfg = {
  /** The part of the page above the line, and the mark at its top right, in millimeters. */
  width: 216,
  height: 240,
  /** The height of the last page. */
  last: 297,
  /** All squares of the last page have this size, as a part of their place. */
  even: 0.74,
  mark: 190,
  step: 2,
  /** How large a square is, as a part of its place. */
  size: { least: 0.44, wave: 0.52, dim: 0.16 },
  wave: { across: 0.031, down: 0.024, shift: 1.1, bend: 0.9, turns: 0.02 },
  /** Where it starts to show between the bottom left, 0, and the top right, 2, and how fast. */
  fade: { from: 0.66, over: 0.8 },
  /** Smaller ones are left out. */
  least: 0.12,
  /** The same as `--round`. */
  round: 0.375,
  half: 0.5,
  places: 2,
} as const;

type Square = { readonly left: number; readonly top: number; readonly size: number };

// A square with the round corner of the piece.
function shape({ left, top, size }: Square): string {
  const turn = size * cfg.round;
  const [side, rest, round] = [size, size - turn, turn].map((one) => one.toFixed(cfg.places));
  return `M${left.toFixed(cfg.places)} ${top.toFixed(cfg.places)}h${side}v${side}h-${rest}a${round} ${round} 0 0 1-${round}-${round}z`;
}

function wave(left: number, top: number): number {
  const { across, down, shift, bend, turns } = cfg.wave;
  const sway = Math.sin(top * turns) * bend;
  return cfg.half + cfg.half * Math.sin(left * across - top * down + shift + sway);
}

function put(picture: SVGElement, paths: Readonly<Record<string, string>>): void {
  picture.replaceChildren(
    ...Object.entries(paths).map(([name, path]) => {
      const one = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      one.setAttribute('class', name);
      one.setAttribute('d', path);
      return one;
    }),
  );
}

/**
 * Draws the squares into a picture, in place of the plain mark that is there without a script.
 *
 * @param picture - Where they go. Its `viewBox` is 216 by 240.
 */
export function sheet(picture: SVGElement): void {
  const { step } = cfg;
  const [wide, high] = [Math.ceil(cfg.width / step), Math.ceil(cfg.height / step)];
  const box = new DOMRect(cfg.width - cfg.mark, 0, cfg.mark, cfg.mark);
  const body = cover(mark.body, { wide, high, step, box });
  const piece = cover(mark.piece, { wide, high, step, box });
  const paths = { body: '', rose: '', dim: '' };
  for (let index = 0; index < wide * high; index += 1) {
    const left = ((index % wide) + cfg.half) * step;
    const top = (Math.floor(index / wide) + cfg.half) * step;
    const part = Math.min(body(index) + piece(index), 1);
    const fade = soft((left / cfg.width + 1 - top / cfg.height - cfg.fade.from) / cfg.fade.over);
    const full = Math.sqrt(part) * (cfg.size.least + cfg.size.wave * wave(left, top));
    const size = step * fade * (part === 0 ? cfg.size.dim : full);
    if (size > cfg.least) {
      const ink = piece(index) > body(index) ? 'rose' : 'body';
      paths[part === 0 ? 'dim' : ink] += shape({
        left: left - size * cfg.half,
        top: top - size * cfg.half,
        size,
      });
    }
  }
  put(picture, paths);
}

/**
 * Draws the band of squares and the piece of the last page.
 *
 * @param picture - Where they go. Its `viewBox` is 216 by 297.
 */
export function finale(picture: SVGElement): void {
  const { band, piece } = plan(cfg.width, cfg.last, cfg.step);
  const size = cfg.step * cfg.even;
  const path = (list: readonly Middle[]): string =>
    list
      .map(({ left, top }) =>
        shape({ left: left - size * cfg.half, top: top - size * cfg.half, size }),
      )
      .join('');
  put(picture, { body: path(band), rose: path(piece) });
}

// What `light.ts` draws on the first page: two rings of light, and the steps of a run.

import { soft } from '#src/brand/field';
import type { Area, Cell, Light, Scene } from '#src/light';

const cfg = {
  /** The distance from square to square, in pixels. */
  step: { wide: 8, narrow: 5.4 },
  /** The middle of the rings and their size: parts of the width and the height, and of the width only
      when everything is in one column. */
  rings: {
    wide: { left: 1.03, top: 0.38, size: 1.05 },
    narrow: { left: 1.02, top: -0.28, size: 0.95 },
  },
  /** Where a ring is, how wide it is, how far it breathes, and how the light goes around it. */
  rose: {
    at: 0.86,
    wide: 0.085,
    sway: 0.02,
    slow: 0.3,
    turns: 3,
    pace: 0.45,
    low: 0.72,
    high: 0.28,
  },
  white: { at: 0.5, wide: 0.2, sway: 0.03, slow: 0.25, turns: 2, pace: -0.35, low: 0.7, high: 0.3 },
  /** Words need a quiet ground: so far around them, in pixels, and so much is left behind them. In
      one column the light ends above them, from this part of the way down. */
  quiet: { reach: 150, left: 0.06, from: 0.5 },
  /** What the light adds to the smallest square. */
  size: { rose: { least: 0.2, more: 0.76 }, white: { least: 0.08, more: 0.9 }, dim: 0.1 },
  least: { rose: 0.3, white: 0.03 },
  /** The first and the last step as parts of the height, and the gap between two, in squares. */
  climb: { from: 0.2, to: 0.86, lost: 0.26, gap: 2 },
  bar: { low: 0.42, high: 0.5, lost: 0.3, pace: 0.1, waits: { least: 0.62, more: 0.3, beat: 1.4 } },
  half: 0.5,
  square: 2,
} as const;

type Ring = (typeof cfg)['rose' | 'white'];
type Kind = 'lost' | 'waits' | 'done';

// How bright a ring is: so far from the middle, at this angle.
function ring(one: Ring, [away, angle]: readonly [number, number], time: number): number {
  const at = one.at + one.sway * Math.sin(time * one.slow);
  const turn = one.low + one.high * Math.sin(angle * one.turns + time * one.pace);
  return Math.exp(-(((away - at) / one.wide) ** cfg.square)) * turn;
}

// How much of the picture is shown at a place, so that the words can be read.
function calm({ isNarrow, near: [words] }: Area, left: number, top: number): number {
  const { reach, left: rest } = cfg.quiet;
  if (!words) {
    return 1;
  }
  if (isNarrow) {
    return 1 - soft((top / words.top - cfg.quiet.from) / (1 - cfg.quiet.from));
  }
  const side = Math.max(words.left - left, left - words.right, 0);
  const above = Math.max(words.top - top, top - words.bottom, 0);
  return rest + (1 - rest) * soft(Math.hypot(side, above) / reach);
}

function glow(spot: readonly [number, number], part: number, time: number): Light {
  const [rose, white] = [ring(cfg.rose, spot, time), ring(cfg.white, spot, time)];
  if (rose > cfg.least.rose && rose > white) {
    return [(cfg.size.rose.least + cfg.size.rose.more * rose) * part, 'rose'];
  }
  const size = (cfg.size.white.least + cfg.size.white.more * white) * part;
  return [Math.max(size, cfg.size.dim), white * part > cfg.least.white ? 'white' : 'dim'];
}

/**
 * Two rings of light around a point beyond the right edge. They leave the first `near` in peace.
 *
 * @param area - What to fill.
 * @returns The squares.
 */
export const rings: Scene = (area) => {
  const { width, height, isNarrow } = area;
  const step = isNarrow ? cfg.step.narrow : cfg.step.wide;
  const { left: across, top: down, size } = cfg.rings[isNarrow ? 'narrow' : 'wide'];
  const unit = isNarrow ? width : height;
  const wide = Math.ceil(width / step);
  return Array.from({ length: wide * Math.ceil(height / step) }, (_none, index): Cell => {
    const left = ((index % wide) + cfg.half) * step;
    const top = (Math.floor(index / wide) + cfg.half) * step;
    const [right, below] = [left - width * across, top - unit * down];
    const spot = [Math.hypot(right, below) / (unit * size), Math.atan2(below, right)] as const;
    const part = calm(area, left, top);
    return { left, top, step, light: (time) => glow(spot, part, time) };
  });
};

// The light goes from step to step. The one that waits for a person beats, and a lost one is dark.
function pulse(kind: Kind, at: number, time: number): Light {
  const { low, high, lost, pace, waits } = cfg.bar;
  if (kind === 'lost') {
    return [lost, 'dim'];
  }
  if (kind === 'waits') {
    return [waits.least + waits.more * Math.sin(time * waits.beat) ** cfg.square, 'rose'];
  }
  const wave = (1 + Math.cos((at - time * pace) * Math.PI * cfg.square)) * cfg.half;
  return [low + high * wave ** cfg.square, 'white'];
}

/**
 * Makes the steps of a run: columns that climb, or one column from top to bottom on a phone.
 *
 * @param kinds - What happens in each step.
 * @returns A scene. Each step stands at its own `near`.
 */
export function steps(kinds: readonly Kind[]): Scene {
  const { from, to, lost, gap } = cfg.climb;
  return ({ width, height, isNarrow, near }) =>
    near.flatMap((box, index) => {
      const step = isNarrow ? cfg.step.narrow : cfg.step.wide;
      const kind = kinds[index] ?? 'done';
      const at = index / near.length;
      const wide = Math.floor((isNarrow ? width : box.width) / step) - (isNarrow ? 0 : gap);
      const high = Math.floor((isNarrow ? box.height : height) / step) - (isNarrow ? gap : 0);
      const level = kind === 'lost' ? lost : from + ((to - from) * index) / (near.length - 1);
      const full = isNarrow ? high : Math.round(high * level);
      const start = isNarrow
        ? { left: 0, end: box.top + high * step }
        : { left: box.left, end: height };
      return Array.from({ length: wide * high }, (_none, count): Cell => {
        const row = Math.floor(count / wide);
        return {
          left: start.left + ((count % wide) + cfg.half) * step,
          top: start.end - (row + cfg.half) * step,
          step,
          light: (time) => (row < full ? pulse(kind, at, time) : [cfg.size.dim, 'dim']),
        };
      });
    });
}

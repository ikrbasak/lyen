// The squares of the first picture: where each is, and how large the light makes it. They never leave
// their places.

import { stride } from '#src/brand/points';
import { mark } from '#src/mark';

const cfg = {
  /** The distance of two squares: a part of the shorter side of the window, and at least so much. The
      same as at the end of the page, see `seat.ts`. */
  cell: { wide: 104, tall: 78, least: 4.5 },
  /** The mark fills a box of 56, which starts at 4. */
  box: { size: 56, from: 4 },
  /** How large a square is, as a part of its place, and how much the wave adds. */
  size: { least: 0.36, wave: 0.6 },
  /** The same for those that are not in the mark. */
  dim: { least: 0.1, wave: 0.16, mix: 0.3 },
  wave: { across: 5.6, down: 3.85, pace: 1.15, bend: 0.9, turns: 4, slow: 0.5 },
  /** They go from the bottom left to the top right, one after the other, over this part of the time. */
  order: 0.6,
  /** In seconds: how long they take to grow when the page opens. */
  open: 1.4,
  /** How small they get when the page is scrolled on. */
  end: 0.3,
  hex: { radix: 16, most: 255, parts: { red: 1, green: 3, blue: 5 }, size: 2 },
  rgba: 4,
  half: 0.5,
} as const;

type Spot = { readonly left: number; readonly top: number };
type Color = readonly number[];
type Cell = {
  readonly home: Spot;
  /** How much of it is in the mark, from 0 to 1. */
  readonly part: number;
  readonly color: Color;
  /** When it is its turn, from 0 for the one at the bottom left to 1. */
  readonly order: number;
};
/** So many squares next to and below each other, this far apart, with the mark in a box. */
export type Grid = {
  readonly wide: number;
  readonly high: number;
  readonly step: number;
  readonly box: DOMRect;
};
/** All squares, and the numbers that are drawn. */
export type Field = {
  readonly width: number;
  readonly height: number;
  readonly step: number;
  readonly cells: readonly Cell[];
  readonly list: Float32Array;
};
/** What changes from frame to frame. */
export type Now = {
  /** In seconds since the page opened. */
  readonly time: number;
  /** How far the page is scrolled on: from 0, when all of the picture is there, to 1. */
  readonly gone: number;
  /** Whether they are as large as they get from the start. */
  readonly isCalm: boolean;
};

/**
 * Goes from 0 to 1 with a soft start and end.
 *
 * @param value - How far it is. What is below 0 or above 1 counts as that.
 * @returns A number from 0 to 1.
 */
export function soft(value: number): number {
  const part = Math.min(Math.max(value, 0), 1);
  return part * part * (1 + (1 - part) + (1 - part));
}

function color(canvas: HTMLElement, name: string, power = 1): Color {
  const hex = getComputedStyle(canvas).getPropertyValue(name).trim();
  return Object.values(cfg.hex.parts).map(
    (at) =>
      (Number.parseInt(hex.slice(at, at + cfg.hex.size), cfg.hex.radix) / cfg.hex.most) * power,
  );
}

/**
 * Tells how much of each square is in a shape. The browser draws it with one pixel for each.
 *
 * @param path - A part of the mark.
 * @param grid - How many squares there are, how far apart they are, and where the mark is.
 * @returns What tells it for the number of a square, from 0 to 1.
 */
export function cover(path: string, grid: Grid): (index: number) => number {
  const { wide, high, step, box } = grid;
  const sheet = new OffscreenCanvas(wide, high).getContext('2d');
  sheet?.scale(1 / step, 1 / step);
  sheet?.translate(box.left, box.top);
  sheet?.scale(box.width / cfg.box.size, box.width / cfg.box.size);
  sheet?.translate(-cfg.box.from, -cfg.box.from);
  sheet?.fill(new Path2D(path));
  const data = sheet?.getImageData(0, 0, wide, high).data;
  return (index) => (data?.[index * cfg.rgba + cfg.rgba - 1] ?? 0) / cfg.hex.most;
}

/**
 * Puts squares in a window, with the mark where the page has room for it.
 *
 * @param canvas - Where they are drawn. Its colors are those of the styles.
 * @param place - Where the mark is.
 * @returns The squares, each in its place.
 */
export function lay(canvas: HTMLCanvasElement, place: HTMLElement): Field {
  const { left, top, width, height } = canvas.getBoundingClientRect();
  const spot = place.getBoundingClientRect();
  const box = new DOMRect(spot.left - left, spot.top - top, spot.width, spot.height);
  const short = Math.min(width, height);
  const step = Math.max(short / (width > height ? cfg.cell.wide : cfg.cell.tall), cfg.cell.least);
  const [wide, high] = [Math.ceil(width / step), Math.ceil(height / step)];
  const body = cover(mark.body, { wide, high, step, box });
  const piece = cover(mark.piece, { wide, high, step, box });
  const colors = {
    white: color(canvas, '--white'),
    rose: color(canvas, '--rose'),
    dim: color(canvas, '--quiet', cfg.dim.mix),
  };
  const squares = Array.from({ length: wide * high }, (_none, index): Cell => {
    const [across, down] = [index % wide, Math.floor(index / wide)];
    const [white, rose] = [body(index), piece(index)];
    return {
      home: { left: (across + cfg.half) * step, top: (down + cfg.half) * step },
      part: Math.min(white + rose, 1),
      color: white + rose === 0 ? colors.dim : colors[rose > white ? 'rose' : 'white'],
      order: (across / wide + 1 - down / high) * cfg.half,
    };
  });
  return { width, height, step, cells: squares, list: new Float32Array(squares.length * stride) };
}

// How bright the wave is at a place, from 0 to 1.
function shine({ width, height }: Field, { left, top }: Spot, time: number): number {
  const short = Math.min(width, height);
  const { across, down, pace, bend, turns, slow } = cfg.wave;
  const sway = Math.sin((top / height) * turns + time * slow) * bend;
  const angle = (left * across - top * down) / short - time * pace + sway;
  return cfg.half + cfg.half * Math.sin(angle);
}

// How far a change is for a square whose turn comes later than that of others, from 0 to 1.
function turn(part: number, { order }: Cell): number {
  return soft((part - order * cfg.order) / (1 - cfg.order));
}

// How large a square is at this moment.
function size(field: Field, cell: Cell, now: Now): number {
  const bright = shine(field, cell.home, now.time);
  if (cell.part === 0) {
    return field.step * (cfg.dim.least + cfg.dim.wave * bright);
  }
  const grown = now.isCalm ? 1 : turn(now.time / cfg.open, cell);
  const left = 1 - turn(now.gone, cell) * (1 - cfg.end);
  return (
    field.step * Math.sqrt(cell.part) * (cfg.size.least + cfg.size.wave * bright) * grown * left
  );
}

/**
 * Writes what has to be drawn into the list.
 *
 * @param field - The squares.
 * @param now - The time, and how far the page is scrolled.
 */
export function light(field: Field, now: Now): void {
  for (const [index, cell] of field.cells.entries()) {
    const { left, top } = cell.home;
    field.list.set([left, top, size(field, cell, now), ...cell.color], index * stride);
  }
}

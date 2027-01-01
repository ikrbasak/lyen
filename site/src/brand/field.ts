// The squares of the first picture: where each belongs, and how it moves there, as on a spring.

import { stride } from '#src/brand/points';
import { mark } from '#src/mark';

const cfg = {
  /** The distance of two squares: a part of the shorter side of the window, and at least so much. */
  cell: { wide: 72, tall: 46, least: 8 },
  /** The mark fills a box of 56, which starts at 4. */
  box: { size: 56, from: 4 },
  /** How large a square is, as a part of its place, and how much the wave adds. */
  size: { least: 0.5, wave: 0.44 },
  /** The same for those that are not in the mark, and for those near the pointer. */
  dim: { least: 0.1, wave: 0.16, near: 0.45, mix: 0.3 },
  wave: { across: 5.6, down: 3.85, pace: 1.15, bend: 0.9, turns: 4, slow: 0.5 },
  /** How far the pointer pushes, as a part of the shorter side, and how hard. */
  touch: { reach: 0.2, push: 0.62, glow: 0.7 },
  /** A spring for each square. */
  spring: { pull: 0.09, keep: 0.74 },
  /** How far they go when they come apart, as parts of the width and the height. */
  apart: { across: 0.42, down: 0.36, fall: 0.21, least: 0.25, shrink: 0.5 },
  /** How they gather when the page opens: each a little later than others. */
  open: { speed: 1.7, noise: 0.35, place: 0.25 },
  /** They get smaller towards the lower end, so that nothing is cut off there. */
  edge: 0.18,
  /** Any numbers without a pattern do. */
  noise: { left: 127.1, scale: 43_758.5453, turn: 1, far: 7, wait: 3 },
  hex: { radix: 16, most: 255, parts: { red: 1, green: 3, blue: 5 }, size: 2 },
  rgba: 4,
  round: 6.283,
  half: 0.5,
} as const;

type Spot = { left: number; top: number };
type Color = readonly number[];
type Cell = {
  readonly home: Readonly<Spot>;
  /** How much of it is in the mark, from 0 to 1. */
  readonly part: number;
  readonly color: Color;
  /** Where it goes when all come apart, and how late it gathers. */
  readonly away: Readonly<Spot>;
  readonly late: number;
  /** How far it is from its place now, and how fast it moves. */
  readonly off: Spot;
  readonly speed: Spot;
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
  /** How many frames of 60 in a second have passed. */
  readonly frames: number;
  /** From 0, when the mark is whole, to 1. */
  readonly gone: number;
  readonly pointer: Readonly<Spot>;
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

function square(value: number): number {
  return value * value;
}

function noise(seed: number): number {
  const value = Math.sin(seed * cfg.noise.left) * cfg.noise.scale;
  return value - Math.floor(value);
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
  const { turn, far, wait } = cfg.noise;
  const squares = Array.from({ length: wide * high }, (_none, index): Cell => {
    const [across, down] = [index % wide, Math.floor(index / wide)];
    const [white, rose] = [body(index), piece(index)];
    const angle = noise(index + turn) * cfg.round;
    const way = cfg.apart.least + noise(index + far) * (1 - cfg.apart.least);
    return {
      home: { left: (across + cfg.half) * step, top: (down + cfg.half) * step },
      part: Math.min(white + rose, 1),
      color: white + rose === 0 ? colors.dim : colors[rose > white ? 'rose' : 'white'],
      away: {
        left: Math.cos(angle) * way * width * cfg.apart.across,
        top: (Math.sin(angle) * way * cfg.apart.down + cfg.apart.fall) * height,
      },
      late:
        noise(index + wait) * cfg.open.noise + (across / wide + 1 - down / high) * cfg.open.place,
      off: { left: 0, top: 0 },
      speed: { left: 0, top: 0 },
    };
  });
  return { width, height, step, cells: squares, list: new Float32Array(squares.length * stride) };
}

// How bright the wave is at a place, from 0 to 1.
function shine({ width, height }: Field, { left, top }: Readonly<Spot>, time: number): number {
  const short = Math.min(width, height);
  const { across, down, pace, bend, turns, slow } = cfg.wave;
  const sway = Math.sin((top / height) * turns + time * slow) * bend;
  const angle = (left * across - top * down) / short - time * pace + sway;
  return cfg.half + cfg.half * Math.sin(angle);
}

// Moves a square towards where it should be, as a spring does, at each frame rate the same.
function pull({ off, speed }: Cell, to: Spot, frames: number): void {
  const keep = cfg.spring.keep ** frames;
  for (const side of ['left', 'top'] as const) {
    speed[side] = (speed[side] + (to[side] - off[side]) * cfg.spring.pull * frames) * keep;
    off[side] += speed[side] * frames;
  }
}

// Moves one square, and tells how large it is.
function move(field: Field, cell: Cell, now: Now): number {
  const { home, part, off, away } = cell;
  const { height, step } = field;
  const reach = Math.min(field.width, height) * cfg.touch.reach;
  const from = {
    left: home.left + off.left - now.pointer.left,
    top: home.top + off.top - now.pointer.top,
  };
  const far = Math.hypot(from.left, from.top);
  const light = shine(field, home, now.time);
  if (part === 0) {
    const glow = Math.exp(-square(far / (reach * cfg.touch.glow)) * cfg.half);
    return step * (cfg.dim.least + cfg.dim.wave * light + cfg.dim.near * glow);
  }
  const whole = now.isCalm ? 1 : soft((now.time - cell.late) * cfg.open.speed);
  const loose = 1 - (1 - now.gone) * whole;
  if (!now.isCalm) {
    const push = far < reach ? (square(1 - far / reach) * reach * cfg.touch.push) / (far + 1) : 0;
    pull(
      cell,
      { left: away.left * loose + from.left * push, top: away.top * loose + from.top * push },
      now.frames,
    );
  }
  const left = (height - home.top - off.top) / (height * cfg.edge);
  const end = 1 - now.gone + now.gone * Math.min(Math.max(left, 0), 1);
  const size = (cfg.size.least + cfg.size.wave * light) * (1 - loose * cfg.apart.shrink);
  return step * Math.sqrt(part) * size * end;
}

/**
 * Moves each square by a frame, and writes what has to be drawn into the list.
 *
 * @param field - The squares.
 * @param now - The time, the pointer and how far the page is scrolled.
 */
export function advance(field: Field, now: Now): void {
  for (const [index, cell] of field.cells.entries()) {
    const size = move(field, cell, now);
    const { home, off } = cell;
    field.list.set([home.left + off.left, home.top + off.top, size, ...cell.color], index * stride);
  }
}

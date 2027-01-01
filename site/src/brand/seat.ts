// The end of the brand page: a band of small squares, and a large piece in it. On the way down the
// piece of the page comes apart, and its squares become the large one. All of it follows the scrolling,
// so it stands still when the reader does.

import { soft } from '#src/brand/field';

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
  size: { dim: 0.14, band: 0.3, wave: 0.64, rose: 0.6, light: 0.34, full: 1.03 },
  wave: { across: 8, down: 3.2 },
  /** The piece goes in one for this part of the way. Then its squares leave one after the other, over the
      next part: first those at the bottom left. */
  whole: 0.3,
  late: { down: 0.55, across: 0.25, noise: 0.2, most: 0.28 },
  /** Ready a little before the page ends. */
  end: 0.94,
  /** How softly each starts and stops, and how soon it goes to the side, so that it avoids the title. */
  way: { soft: 0.55, side: 0.62 },
  sway: { across: 0.16, down: 0.13 },
  /** How fast the squares fill up when the title is pointed at. */
  fill: 0.2,
  near: 0.01,
  most: 2,
  /** Any numbers without a pattern do. */
  noise: { left: 127.1, scale: 43_758.5453, across: 9, down: 5 },
  half: 0.5,
} as const;

/** The square of the piece on the page. */
export type Place = { readonly left: number; readonly top: number; readonly width: number };
/** Shows how far the squares are on their way, from 0 to 1. Without a place, all have arrived. */
export type Seat = (from: Place | undefined, part: number) => void;

type Spot = { readonly left: number; readonly top: number };
/** A square: its middle, and its size. */
export type Square = Spot & { readonly size: number };
/** One of the large piece, and where it is in it, from 0 to 1. */
type Part = Square & { readonly across: number; readonly down: number };
/** All squares of the end: small dots above the band, the band, and the piece in it. */
export type Plan = {
  readonly step: number;
  readonly dim: readonly Square[];
  readonly band: readonly Square[];
  readonly piece: readonly Part[];
};
type Pen = CanvasRenderingContext2D;

function noise(seed: number): number {
  const value = Math.sin(seed * cfg.noise.left) * cfg.noise.scale;
  return value - Math.floor(value);
}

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

// Each has the round corner of the piece.
function fill(pen: Pen, list: readonly Square[], color: string): void {
  pen.fillStyle = getComputedStyle(pen.canvas).getPropertyValue(color);
  pen.beginPath();
  for (const { left, top, size } of list) {
    const from = size * cfg.half;
    pen.roundRect(left - from, top - from, size, size, [0, 0, 0, size * cfg.round]);
  }
  pen.fill();
}

// Makes a canvas as sharp as the screen, and empties it.
function sharpen(pen: Pen): void {
  const { canvas } = pen;
  const scale = Math.min(devicePixelRatio, cfg.most);
  canvas.width = Math.round(canvas.clientWidth * scale);
  canvas.height = Math.round(canvas.clientHeight * scale);
  pen.scale(scale, scale);
}

type Way = {
  readonly from: Place;
  /** The top left of the large piece. */
  readonly goal: Spot;
  readonly to: Place;
  readonly part: number;
  readonly step: number;
};

function mix(first: number, last: number, part: number): number {
  return first + (last - first) * part;
}

// How far something is that starts softly, but not as slowly as `soft`.
function ease(part: number): number {
  return soft(part) * cfg.way.soft + part * (1 - cfg.way.soft);
}

// Where the small piece is, as long as it has squares.
function carry({ from, goal }: Way, part: number): Spot {
  const go = ease(part);
  return { left: mix(from.left, goal.left, go ** cfg.way.side), top: mix(from.top, goal.top, go) };
}

// Where a square is: first in the small piece, and then on its way from there to the large one.
function fly(one: Part, index: number, way: Way): Square {
  const { from, to, part, step } = way;
  const { down, across, noise: wild, most } = cfg.late;
  const late = (1 - one.down) * down + one.across * across + noise(index) * wild;
  const start = cfg.whole + late * most;
  const time = cfg.end - cfg.whole - most;
  const own = Math.min(Math.max((part - start) / time, 0), 1);
  const go = ease(own);
  const sway = Math.sin(Math.PI * own);
  const bend = (seed: number): number => (noise(index + seed) - cfg.half) * sway;
  const spot = carry(way, Math.min(part, start));
  const first = (from.width / to.width) * step * cfg.size.full;
  return {
    left:
      mix(spot.left + one.across * from.width, to.left + one.left, go) +
      bend(cfg.noise.across) * innerWidth * cfg.sway.across,
    top:
      mix(spot.top + one.down * from.width, to.top + one.top, go) +
      bend(cfg.noise.down) * innerHeight * cfg.sway.down,
    size: mix(first, one.size, go),
  };
}

// The small piece, as long as it goes in one.
function small(way: Way): Square {
  const { left, top } = carry(way, way.part);
  const { width } = way.from;
  return { left: left + width * cfg.half, top: top + width * cfg.half, size: width };
}

// Fills the squares up while the title is pointed at, and tells how far that is. The arrow goes round as
// long, and ends its last round.
function hover(link: HTMLElement, show: (full: number) => void): void {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const view = { full: 0, next: 0 };
  const go = (): void => {
    cancelAnimationFrame(view.next);
    const goal = link.matches(':is(:hover, :focus-visible)') ? 1 : 0;
    const rest = goal - view.full;
    const isNear = calm.matches || Math.abs(rest) < cfg.near;
    view.full = isNear ? goal : view.full + rest * cfg.fill;
    show(view.full);
    if (!isNear) {
      view.next = requestAnimationFrame(go);
    }
  };
  for (const event of ['pointerenter', 'pointerleave', 'focus', 'blur']) {
    link.addEventListener(event, go);
  }
  link.addEventListener('animationstart', () => {
    link.dataset.round = '';
  });
  link.addEventListener('animationiteration', () => {
    if (!link.matches(':is(:hover, :focus-visible)')) {
      delete link.dataset.round;
    }
  });
}

/**
 * Draws the end of the page.
 *
 * @param end - The last section, with a canvas for the band and a link.
 * @param sky - A canvas as large as the window, for the squares on their way.
 * @returns What moves the squares, if the browser can draw.
 */
export function seat(end: HTMLElement, sky: HTMLCanvasElement): Seat | undefined {
  const canvas = end.querySelector('canvas');
  const [still, moving] = [canvas?.getContext('2d'), sky.getContext('2d')];
  if (!canvas || !still || !moving) {
    return undefined;
  }
  const now: { from: Place | undefined; part: number; full: number; plan: Plan } = {
    from: undefined,
    part: 1,
    full: 0,
    plan: plan(canvas.clientWidth, canvas.clientHeight),
  };
  const draw = (): void => {
    // The canvas goes with the window, and its squares are on the page, so they never shake.
    const high = document.documentElement.scrollHeight - sky.clientHeight;
    const top = Math.max(Math.min(scrollY, high), 0);
    sky.style.transform = `translateY(${top}px)`;
    moving.clearRect(0, 0, sky.clientWidth, sky.clientHeight);
    const box = canvas.getBoundingClientRect();
    const { step, piece } = now.plan;
    const to = {
      left: box.left + scrollX,
      top: box.top + scrollY,
      width: Math.sqrt(piece.length) * step,
    };
    const { from, part, full } = now;
    if (part === 0) {
      return;
    }
    const [{ left, top: down } = { left: 0, top: 0 }] = piece;
    const goal = { left: to.left + left, top: to.top + down };
    const way = from && { from, to, goal, part, step };
    const list =
      way && part <= cfg.whole
        ? [small(way)]
        : piece.map((one, index) =>
            way
              ? fly(one, index, way)
              : { left: to.left + one.left, top: to.top + one.top, size: one.size },
          );
    const most = step * cfg.size.full;
    fill(
      moving,
      list.map((one) => ({
        left: one.left,
        top: one.top - top,
        size: one.size + Math.max(most - one.size, 0) * full,
      })),
      '--rose',
    );
  };
  const fit = (): void => {
    now.plan = plan(canvas.clientWidth, canvas.clientHeight);
    sharpen(still);
    sharpen(moving);
    fill(still, now.plan.dim, '--line');
    fill(still, now.plan.band, '--white');
    draw();
  };
  const watch = new ResizeObserver(fit);
  watch.observe(canvas);
  watch.observe(sky);
  const link = end.querySelector('a');
  if (link) {
    hover(link, (full) => {
      now.full = full;
      draw();
    });
  }
  return (from, part) => {
    now.from = from;
    now.part = part;
    draw();
  };
}

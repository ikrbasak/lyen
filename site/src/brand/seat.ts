// The end of the brand page: a band of small squares, and a large piece in it. On the way down the
// piece of the page comes apart, and its squares become the large one. All of it follows the scrolling,
// so it stands still when the reader does.

import { plan } from '#src/brand/band';
import type { Part, Plan, Spot, Square } from '#src/brand/band';
import { soft } from '#src/brand/field';

const cfg = {
  /** The round corner of a square, as `--round`, and its size when it is full, as a part of its place. */
  round: 0.375,
  full: 1.03,
  /** The piece goes in one until so much is left to scroll, as a part of the height of the window, but
      at least for this part of the way. On the way it gets as small as `small`, in pixels. */
  rest: 0.8,
  whole: 0.3,
  small: 48,
  shrink: 4,
  /** Then its squares leave one after the other, first those at the bottom left. All of this are parts of
      what is left. They are ready a little before the page ends. */
  late: { down: 0.55, across: 0.25, noise: 0.2, most: 0.4 },
  end: 0.92,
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
/** Shows how far the squares are on their way, from 0 to 1, and how much has to be scrolled for all of it.
    Without a place, all have arrived. */
export type Seat = (from: Place | undefined, part: number, length?: number) => void;

type Pen = CanvasRenderingContext2D;

function noise(seed: number): number {
  const value = Math.sin(seed * cfg.noise.left) * cfg.noise.scale;
  return value - Math.floor(value);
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
  /** The part of the way on which it goes in one. */
  readonly whole: number;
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
function carry({ from, goal, whole }: Way, part: number): Place {
  const go = ease(part);
  const less = soft((part * cfg.shrink) / whole);
  return {
    left: mix(from.left, goal.left, go ** cfg.way.side),
    top: mix(from.top, goal.top, go),
    width: mix(from.width, Math.min(from.width, cfg.small), less),
  };
}

// Where a square is: first in the small piece, and then on its way from there to the large one.
function fly(one: Part, index: number, way: Way): Square {
  const { to, part, step, whole } = way;
  const { down, across, noise: wild, most } = cfg.late;
  const late = ((1 - one.down) * down + one.across * across + noise(index) * wild) * most;
  const left = 1 - whole;
  const time = ((part - whole) / left - late) / (cfg.end - most);
  const own = Math.min(Math.max(time, 0), 1);
  const go = ease(own);
  const sway = Math.sin(Math.PI * own);
  const bend = (seed: number): number => (noise(index + seed) - cfg.half) * sway;
  const spot = carry(way, Math.min(part, whole + late * left));
  const first = (spot.width / to.width) * step * cfg.full;
  return {
    left:
      mix(spot.left + one.across * spot.width, to.left + one.left, go) +
      bend(cfg.noise.across) * innerWidth * cfg.sway.across,
    top:
      mix(spot.top + one.down * spot.width, to.top + one.top, go) +
      bend(cfg.noise.down) * innerHeight * cfg.sway.down,
    size: mix(first, one.size, go),
  };
}

// The small piece, as long as it goes in one.
function small(way: Way): Square {
  const { left, top, width } = carry(way, way.part);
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
  const now: { from: Place | undefined; part: number; length: number; full: number; plan: Plan } = {
    from: undefined,
    part: 1,
    length: 1,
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
    const whole = Math.max(1 - (innerHeight * cfg.rest) / now.length, cfg.whole);
    const way = from && { from, to, goal, whole, part, step };
    const isWhole = way !== undefined && part <= way.whole;
    sky.toggleAttribute('data-whole', isWhole);
    const list = isWhole
      ? [small(way)]
      : piece.map((one, index) =>
          way
            ? fly(one, index, way)
            : { left: to.left + one.left, top: to.top + one.top, size: one.size },
        );
    const most = step * cfg.full;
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
  return (from, part, length = 1) => {
    Object.assign(now, { from, part, length });
    draw();
  };
}

// Pictures of the first page in small squares, like those of the brand page. A scene says where the
// squares are, and how large the light makes each one.

import { soft } from '#src/brand/field';

const cfg = {
  /** How often it is drawn again, in milliseconds. Light this slow needs no more, and it saves power. */
  pause: 30,
  /** More pixels than these cannot be seen. */
  sharp: 2,
  /** The squares grow in this many seconds, from the bottom left to the top right. */
  open: 1.4,
  order: 0.6,
  /** The moment that people see who want less motion. */
  still: 3,
  /** The largest and the smallest square, as parts of its place, and its round corner. */
  most: 0.96,
  least: 0.05,
  corner: 0.375,
  second: 1000,
  half: 0.5,
} as const;

const inks = {
  dim: '--sl-color-gray-5',
  white: '--sl-color-white',
  rose: '--sl-color-accent',
} as const;

/** Which color a square has. */
export type Tone = keyof typeof inks;
/** How large a square is, from 0 to 1, and its color. */
export type Light = readonly [size: number, tone: Tone];
/** A square: its middle, its place, and its light at a time in seconds. */
export type Cell = {
  readonly left: number;
  readonly top: number;
  readonly step: number;
  readonly light: (time: number) => Light;
};
/** What a scene has to fill, and what is around it. */
export type Area = {
  readonly width: number;
  readonly height: number;
  /** Whether everything is in one column. */
  readonly isNarrow: boolean;
  /** The boxes of all elements with `data-near` next to the canvas, as seen from its corner. */
  readonly near: readonly DOMRect[];
};
/** Lays the squares out. It is called again when a size changes. */
export type Scene = (area: Area) => readonly Cell[];

function measure(canvas: HTMLCanvasElement, near: readonly Element[]): Area {
  const { left, top, width, height } = canvas.getBoundingClientRect();
  return {
    width,
    height,
    isNarrow: !matchMedia('(min-width: 62rem)').matches,
    near: near.map((one) => {
      const box = one.getBoundingClientRect();
      return new DOMRect(box.left - left, box.top - top, box.width, box.height);
    }),
  };
}

// How far a square has grown, from 0 to 1, so many seconds after the picture was first seen.
function grown({ left, top }: Cell, { width, height }: Area, time: number): number {
  const order = (left / width + 1 - top / height) * cfg.half;
  return soft((time / cfg.open - order * cfg.order) / (1 - cfg.order));
}

function draw(
  pen: CanvasRenderingContext2D,
  { area, cells }: { readonly area: Area; readonly cells: readonly Cell[] },
  time: number,
): void {
  const shapes = { dim: new Path2D(), white: new Path2D(), rose: new Path2D() };
  for (const cell of cells) {
    const [size, tone] = cell.light(time);
    const part = Math.min(size, cfg.most) * grown(cell, area, time);
    if (part > cfg.least) {
      const side = part * cell.step;
      const [left, top] = [cell.left - side * cfg.half, cell.top - side * cfg.half];
      shapes[tone].roundRect(left, top, side, side, [0, 0, 0, side * cfg.corner]);
    }
  }
  const style = getComputedStyle(pen.canvas);
  pen.clearRect(0, 0, area.width, area.height);
  for (const tone of ['dim', 'white', 'rose'] as const) {
    pen.fillStyle = style.getPropertyValue(inks[tone]);
    pen.fill(shapes[tone]);
  }
}

/**
 * Draws a scene, and lets its light move while it can be seen.
 *
 * @param canvas - Where to draw. Its size comes from the styles.
 * @param scene - What to draw.
 */
export function shine(canvas: HTMLCanvasElement, scene: Scene): void {
  const pen = canvas.getContext('2d');
  if (!pen) {
    return;
  }
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const near = [...(canvas.parentElement?.querySelectorAll('[data-near]') ?? [])];
  const area = measure(canvas, near);
  const now = { area, cells: scene(area), time: 0, last: 0, isSeen: false };

  const show = (): void => {
    draw(pen, now, calm.matches ? cfg.still : now.time);
  };
  const fit = (): void => {
    now.area = measure(canvas, near);
    now.cells = scene(now.area);
    const sharp = Math.min(devicePixelRatio, cfg.sharp);
    canvas.width = now.area.width * sharp;
    canvas.height = now.area.height * sharp;
    pen.scale(sharp, sharp);
    show();
  };
  const next = (at: number): void => {
    if (!now.isSeen || calm.matches) {
      return;
    }
    if (at - now.last > cfg.pause) {
      // The light goes on from where it was after the picture was out of sight.
      now.time += Math.min(at - now.last, cfg.pause / cfg.half) / cfg.second;
      now.last = at;
      show();
    }
    requestAnimationFrame(next);
  };

  const sizes = new ResizeObserver(fit);
  for (const one of [canvas, ...near]) {
    sizes.observe(one);
  }
  calm.addEventListener('change', () => {
    show();
    requestAnimationFrame(next);
  });
  new IntersectionObserver((entries) => {
    const isSeen = entries.at(-1)?.isIntersecting ?? true;
    if (isSeen && !now.isSeen) {
      requestAnimationFrame(next);
    }
    now.isSeen = isSeen;
  }).observe(canvas);
}

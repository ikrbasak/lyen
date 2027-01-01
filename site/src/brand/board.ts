// The boxes below Run: a fixed number of them, each with room for one run. They are outlines at first,
// fill up and flicker while it measures, and then as many turn white as runs fit into a frame.

/** How many boxes there are. It fills even rows with each `aspect-ratio` that `brand.css` gives. */
export const room = 2000;

const cfg = {
  /** The part of a box that is empty around it. */
  gap: 0.3,
  /** The round corner of the piece, as a part of its width. The same as `--round`. */
  round: 0.375,
  /** How much of a color is seen: the outline, and a box that waits for its answer. */
  alpha: { edge: 0.4, fill: 0.16 },
  /** How long it takes, in milliseconds: to fill up, for one light to go out, and to show the answer. */
  time: { fill: 200, light: 600, show: 600 },
  /** So many light up in each frame, and this part of them in rose. */
  lights: { each: 5, rose: 0.2 },
  half: 0.5,
} as const;

type Mode = 'idle' | 'run' | 'end';
type Light = { readonly from: number; readonly isRose: boolean };
type View = { mode: Mode; from: number; runs: number; next: number };
type Sheet = {
  readonly canvas: HTMLCanvasElement;
  readonly pen: CanvasRenderingContext2D;
  readonly lights: Map<number, Light>;
  readonly view: View;
};

// Adds some boxes to the path, all with the same look.
function trace({ canvas, pen }: Sheet, list: Iterable<number>, inset = 0): void {
  const { clientWidth: width, clientHeight: height } = canvas;
  const row = Math.round(Math.sqrt((room * width) / height));
  const cell = width / row;
  const side = cell * (1 - cfg.gap) - inset - inset;
  pen.beginPath();
  for (const index of list) {
    const left = (index % row) * cell + inset;
    const top = Math.floor(index / row) * cell + inset;
    pen.roundRect(left, top, side, side, [0, 0, 0, side * cfg.round]);
  }
}

function range(from: number, to: number): readonly number[] {
  return Array.from({ length: Math.max(to - from, 0) }, (_none, index) => from + index);
}

// How a part of them looks.
type Look = { readonly list: Iterable<number>; readonly color: string; readonly alpha: number };

function fill(own: Sheet, { list, color, alpha }: Look): void {
  const { pen } = own;
  pen.globalAlpha = alpha;
  pen.fillStyle = color;
  trace(own, list);
  pen.fill();
}

// Draws all of them as they are at this moment.
function draw(own: Sheet, now: number): void {
  const { canvas, pen, lights, view } = own;
  const part = (time: number): number => Math.min((now - view.from) / time, 1);
  const filled = { idle: 0, run: part(cfg.time.fill), end: 1 - part(cfg.time.show) }[view.mode];
  const done = view.mode === 'end' ? Math.ceil(part(cfg.time.show) * view.runs) : 0;
  const color = (name: string): string => getComputedStyle(canvas).getPropertyValue(name);
  const rest = range(done, room);
  pen.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
  pen.globalAlpha = cfg.alpha.edge;
  pen.strokeStyle = color('--quiet');
  trace(own, rest, cfg.half);
  pen.stroke();
  fill(own, { list: rest, color: color('--quiet'), alpha: cfg.alpha.fill * filled });
  const colors = { white: color('--white'), rose: color('--rose') };
  for (const [index, { from, isRose }] of lights) {
    const alpha = Math.max(1 - (now - from) / cfg.time.light, 0);
    fill(own, { list: [index], color: isRose ? colors.rose : colors.white, alpha });
  }
  fill(own, { list: range(0, done), color: colors.white, alpha: 1 });
}

// Lights that are out make place for new ones, as long as it runs.
function light({ lights, view }: Sheet, now: number): void {
  for (const [index, { from }] of lights) {
    if (now - from > cfg.time.light) {
      lights.delete(index);
    }
  }
  if (view.mode === 'run') {
    for (let count = 0; count < cfg.lights.each; count += 1) {
      const isRose = Math.random() < cfg.lights.rose;
      lights.set(Math.floor(Math.random() * room), { from: now, isRose });
    }
  }
}

function size(own: Sheet): void {
  const { canvas, pen } = own;
  canvas.width = canvas.clientWidth * devicePixelRatio;
  canvas.height = canvas.clientHeight * devicePixelRatio;
  pen.scale(devicePixelRatio, devicePixelRatio);
  draw(own, performance.now());
}

/** What the boxes can show. */
export type Show = {
  /** That it measures. */
  readonly start: () => void;
  /** How many runs fit, or nothing if there is no answer. */
  readonly end: (runs?: number) => void;
};

/**
 * Draws the boxes below Run.
 *
 * @returns What changes them, if the browser can draw.
 */
export function board(): Show | undefined {
  const canvas = document.querySelector<HTMLCanvasElement>('.speed canvas');
  const pen = canvas?.getContext('2d');
  if (!canvas || !pen) {
    return undefined;
  }
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const view: View = { mode: 'idle', from: 0, runs: 0, next: 0 };
  const own: Sheet = { canvas, pen, lights: new Map(), view };
  const step = (now: number): void => {
    light(own, now);
    draw(own, now);
    if (view.mode === 'run' || now - view.from < cfg.time.show || own.lights.size > 0) {
      view.next = requestAnimationFrame(step);
    }
  };
  const turn = (mode: Mode, runs = 0): void => {
    cancelAnimationFrame(view.next);
    Object.assign(view, { mode, runs: Math.min(runs, room), from: performance.now() });
    if (calm.matches) {
      // As it looks at the end of each change.
      draw(own, view.from + cfg.time.show);
      view.from = 0;
      return;
    }
    view.next = requestAnimationFrame(step);
  };
  new ResizeObserver(() => {
    size(own);
  }).observe(canvas);
  return {
    start: (): void => {
      turn('run');
    },
    end: (runs): void => {
      turn('end', runs);
    },
  };
}

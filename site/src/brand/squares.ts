// The picture of the runs that fit into a frame: a square for each, in the shape of the piece. They
// come one after the other, row by row, so fast that they look like they just ran.

const cfg = {
  /** A square with its gap, in pixels. */
  cell: { most: 14, least: 3, step: 0.1, gap: 0.3 },
  /** The round corner of the piece, as a part of its width. The same as `--round`. */
  round: 0.375,
  /** How long it takes until all are there, however many they are. */
  time: 1000,
  /** So much of the picture has to be in view. The first row is at its top. */
  seen: 0.1,
} as const;

/** Which picture is the newest. An older one stops. */
const state = { turn: 0 };

// Calls back once the picture is in view.
function wait(canvas: HTMLCanvasElement, start: () => void): void {
  const watch = new IntersectionObserver(
    (list) => {
      if (list.some(({ isIntersecting }) => isIntersecting)) {
        watch.disconnect();
        start();
      }
    },
    { threshold: cfg.seen },
  );
  watch.observe(canvas);
}

// Wipes the canvas, and gives what draws on it up to a number of squares.
function sheet(canvas: HTMLCanvasElement, runs: number): (end: number) => void {
  const pen = canvas.getContext('2d');
  const { clientWidth: width, clientHeight: height } = canvas;
  canvas.width = width * devicePixelRatio;
  canvas.height = height * devicePixelRatio;
  const { most, least, gap } = cfg.cell;
  // As large as they can be, so that the last row still fits.
  let cell: number = most;
  while (cell > least && Math.ceil(runs / Math.floor(width / cell)) * cell > height) {
    cell -= cfg.cell.step;
  }
  const side = cell * (1 - gap);
  const row = Math.floor(width / cell);
  let count = 0;
  return (end) => {
    if (!pen) {
      return;
    }
    pen.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    pen.fillStyle = getComputedStyle(canvas).color;
    pen.beginPath();
    for (; count < end; count += 1) {
      const [left, top] = [(count % row) * cell, Math.floor(count / row) * cell];
      pen.roundRect(left, top, side, side, [0, 0, 0, side * cfg.round]);
    }
    pen.fill();
  };
}

/**
 * Draws one square for each run that fits into a frame.
 *
 * @param runs - How many.
 */
export function squares(runs: number): void {
  const canvas = document.querySelector('canvas');
  if (!canvas) {
    return;
  }
  const fill = sheet(canvas, runs);
  state.turn += 1;
  const { turn } = state;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    fill(runs);
    return;
  }
  let from = 0;
  const step = (now: number): void => {
    from ||= now;
    if (turn !== state.turn) {
      return;
    }
    const part = Math.min((now - from) / cfg.time, 1);
    fill(Math.ceil(part * runs));
    if (part < 1) {
      requestAnimationFrame(step);
    }
  };
  wait(canvas, () => {
    requestAnimationFrame(step);
  });
}

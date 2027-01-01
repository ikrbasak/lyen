// A landscape in small squares: the piece of the logo sets like a sun into a valley that has the
// shape of its socket. It is drawn and not loaded, so it is sharp on each screen and costs nothing.

const cfg = {
  /** The distance from square to square, and the size of the largest, in pixels. */
  cell: 13,
  square: 10,
  /** How often it is drawn again, in milliseconds. Slow squares look calm, and save power. */
  pause: 90,
  /** How far the pointer lights squares up, in pixels. */
  reach: 150,
  /** How much is left of the picture behind words, and how far from them it is whole again. */
  quiet: { power: 0.22, reach: 170 },
  ink: { red: 226, green: 232, blue: 235 },
  accent: { red: 232, green: 117, blue: 120 },
  /** Places go from 0 to 1, and a size is a part of the height. */
  sun: { left: 0.87, top: 0.26, size: 0.17, glow: 5.2, power: 0.95, dusk: 0.25 },
  /** Where it is on a phone, and how much of the width it may take there. */
  phone: { top: 0.14, size: 0.3 },
  /** From the back to the front: where a range is, how it looks, and how it bends to the sun. */
  hills: [
    { line: 0.56, seed: 1.2, rough: 0.1, bend: 0.34, power: 0.14 },
    { line: 0.7, seed: 4.4, rough: 0.08, bend: 0.2, power: 0.084 },
    { line: 0.84, seed: 8.9, rough: 0.05, bend: 0, power: 0.042 },
  ],
  /** The light on the edge of a hill. */
  edge: { thin: 26, power: 0.3, halo: 0.5, warm: 1.3 },
  /** Three waves make a range. */
  waves: [
    { length: 3.1, shift: 1, height: 0.5 },
    { length: 7.3, shift: 2.3, height: 0.28 },
    { length: 17.9, shift: 5.1, height: 0.14 },
  ],
  sky: { left: 9, top: 14, drift: 0.25, fall: 0.18, cloud: 0.1, halo: 0.5, warm: 1.1, least: 0.03 },
  /** How much of the light is steady, how much differs by square, and how much pulses. */
  glimmer: { steady: 0.62, noise: 0.28, pulse: 0.09, pace: 0.5, spread: 40 },
  touch: 0.35,
  /** Where the picture starts to end, and the weakest light that is drawn. */
  fade: 0.72,
  least: 0.025,
  /** The size of a square without light, as a part of the largest. */
  dim: 0.45,
  clear: 0.9,
  middle: 0.5,
  /** Any numbers without a pattern do. */
  noise: { left: 127.1, top: 311.7, scale: 43_758.5453 },
  second: 1000,
} as const;

type Light = {
  /** From 0 to 1. */
  readonly power: number;
  /** How much of it is the accent, from 0 to 1. */
  readonly warm: number;
};

function clamp(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

function smooth(from: number, to: number, value: number): number {
  const at = clamp((value - from) / (to - from));
  // The same as `3 * at ** 2 - 2 * at ** 3`.
  return at * at * (1 + (1 - at) + (1 - at));
}

// The same number between 0 and 1 for the same square each time.
function grain(left: number, top: number): number {
  const value = Math.sin(left * cfg.noise.left + top * cfg.noise.top) * cfg.noise.scale;
  return value - Math.floor(value);
}

// How far a range of hills goes up or down at a place.
function ridge(at: number, seed: number): number {
  return cfg.waves.reduce(
    (sum, { length, shift, height }) => sum + Math.sin(at * length + seed * shift) * height,
    0,
  );
}

// How far a point is outside of the piece: a square whose lower left corner is round.
function piece(left: number, top: number, size: number): number {
  const isCorner = left < 0 && top > 0;
  return isCorner ? Math.hypot(left, top) - size : Math.max(Math.abs(left), Math.abs(top)) - size;
}

type Box = {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
};

// How much of the picture to show at a place, so that the words on it can be read.
function calm(left: number, top: number, words: Box | undefined): number {
  if (!words) {
    return 1;
  }
  const side = Math.max(words.left - left, left - words.right, 0);
  const above = Math.max(words.top - top, top - words.bottom, 0);
  const away = smooth(0, cfg.quiet.reach, Math.hypot(side, above));
  return cfg.quiet.power + (1 - cfg.quiet.power) * away;
}

// What the picture has at a place. `left` and `top` go from 0 to 1, and `wide` is its shape.
function look(left: number, top: number, wide: number, time: number): Light {
  const { edge, sky } = cfg;
  const isPhone = wide < 1;
  const sun = {
    ...cfg.sun,
    top: isPhone ? cfg.phone.top : cfg.sun.top,
    size: Math.min(cfg.sun.size, wide * cfg.phone.size),
  };
  const gone = piece((left - sun.left) * wide, top - sun.top, sun.size);
  const halo = Math.exp(-Math.max(gone, 0) * sun.glow);
  const near = cfg.hills
    .map(({ line, seed, rough, bend, power }) => ({
      line: line + ridge(left * wide, seed) * rough - Math.abs(left - sun.left) * bend,
      power,
    }))
    .findLast(({ line }) => top > line);
  if (near) {
    // The edge of a hill catches the light, and below it gets dark.
    const shine = Math.exp(-(top - near.line) * edge.thin);
    return {
      power: near.power + shine * (edge.power + halo * edge.halo),
      warm: shine * halo * edge.warm,
    };
  }
  if (gone < 0) {
    return { power: sun.power - smooth(sun.top, sun.top + sun.size, top) * sun.dusk, warm: 1 };
  }
  const cloud =
    Math.sin(left * sky.left + time * sky.drift) * Math.sin(top * sky.top - time * sky.fall);
  return { power: halo * sky.halo + clamp(cloud) * sky.cloud + sky.least, warm: halo * sky.warm };
}

// The color between the ink and the accent.
function blend(mix: number, light: number): string {
  const { ink, accent } = cfg;
  const red = Math.round(ink.red + (accent.red - ink.red) * mix);
  const green = Math.round(ink.green + (accent.green - ink.green) * mix);
  const blue = Math.round(ink.blue + (accent.blue - ink.blue) * mix);
  return `rgb(${red} ${green} ${blue} / ${clamp(light * cfg.clear)})`;
}

// How bright a square is compared to what it shows. Each has a pace of its own.
function glimmer(noise: number, time: number): number {
  const { steady, noise: part, pulse, pace, spread } = cfg.glimmer;
  const wave = Math.sin(time * (pace + noise) + noise * spread);
  return steady + noise * part + (wave + 1) * pulse;
}

/**
 * Draws the landscape, and lets it glimmer while it can be seen.
 *
 * @param canvas - Where to draw. Its size comes from the styles.
 */
export function paint(canvas: HTMLCanvasElement): void {
  const pen = canvas.getContext('2d');
  if (!pen) {
    return;
  }
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const pointer = { left: -cfg.reach, top: -cfg.reach };
  const size = { width: 0, height: 0 };
  const text = canvas.parentElement?.querySelector('[data-words]');
  const view: { words?: Box | undefined } = {};
  let isSeen = true;
  let last = 0;

  const draw = (time: number): void => {
    const { width, height } = size;
    pen.clearRect(0, 0, width, height);
    for (let top = 0; top < height; top += cfg.cell) {
      for (let left = 0; left < width; left += cfg.cell) {
        const { power, warm } = look(left / width, top / height, width / height, time);
        const away = Math.hypot(left - pointer.left, top - pointer.top);
        const touch = clamp(1 - away / cfg.reach) * cfg.touch;
        // It ends softly at the bottom.
        const shown = (1 - smooth(cfg.fade, 1, top / height)) * calm(left, top, view.words);
        const light = (power * glimmer(grain(left, top), time) + touch) * shown;
        if (light > cfg.least) {
          const side = cfg.square * (cfg.dim + clamp(light) * (1 - cfg.dim));
          const gap = (cfg.cell - side) * cfg.middle;
          pen.fillStyle = blend(clamp(warm + touch), light);
          pen.fillRect(left + gap, top + gap, side, side);
        }
      }
    }
  };

  const fit = (): void => {
    const { width, height, left, top } = canvas.getBoundingClientRect();
    const box = text?.getBoundingClientRect();
    view.words = box && {
      left: box.left - left,
      right: box.right - left,
      top: box.top - top,
      bottom: box.bottom - top,
    };
    Object.assign(size, { width, height });
    canvas.width = width * devicePixelRatio;
    canvas.height = height * devicePixelRatio;
    pen.scale(devicePixelRatio, devicePixelRatio);
    draw(last / cfg.second);
  };

  const next = (now: number): void => {
    if (!isSeen || still.matches) {
      return;
    }
    if (now - last > cfg.pause) {
      last = now;
      draw(now / cfg.second);
    }
    requestAnimationFrame(next);
  };

  new ResizeObserver(fit).observe(canvas);
  new IntersectionObserver(([entry]) => {
    isSeen = entry?.isIntersecting ?? true;
    requestAnimationFrame(next);
  }).observe(canvas);
  document.addEventListener('pointermove', ({ clientX, clientY }) => {
    const { left, top } = canvas.getBoundingClientRect();
    Object.assign(pointer, { left: clientX - left, top: clientY - top });
  });
}

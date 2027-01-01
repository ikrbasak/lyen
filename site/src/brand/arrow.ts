// The logo at the top of the brand page becomes an arrow home. Both shapes have the same commands, so
// each number can go from one to the other. CSS cannot do that in every browser.

const cfg = {
  /** In milliseconds. */
  time: 450,
  /** How soft it ends. */
  ease: 3,
  places: 2,
} as const;

const shapes = {
  // The body turns into a head with a small tip, and arms of 9, which is the stroke of the letters.
  head: {
    logo: 'M4 4L24 4L24 24A16 16 0 0 0 40 40L60 40L60 60L40 60A36 36 0 0 1 4 24Z',
    arrow:
      'M30.43 8.95L35.97 16.05L16.52 31.21A1 1 0 0 0 16.52 32.79L35.97 47.95L30.43 55.05L5.93 35.94A5 5 0 0 1 5.93 28.06Z',
  },
  // The piece turns into the shaft: round at the left, and straight at the right.
  shaft: {
    logo: 'M28 4L60 4L60 36L40 36A12 12 0 0 1 28 24L28 4A0 0 0 0 1 28 4Z',
    arrow:
      'M27.7 27.5L60 27.5L60 36.5L27.7 36.5A4.5 4.5 0 0 1 23.2 32L23.2 32A4.5 4.5 0 0 1 27.7 27.5Z',
  },
} as const;

const number = /\d+(?:\.\d+)?/gu;

function mix(one: string, two: string, part: number): string {
  const goal = [...two.matchAll(number)].map(([text]) => Number(text));
  let index = 0;
  return one.replaceAll(number, (text) => {
    const from = Number(text);
    const to = goal[index] ?? from;
    index += 1;
    return (from + (to - from) * part).toFixed(cfg.places).replace(/\.00$/u, '');
  });
}

/**
 * Turns the logo into an arrow while it is pointed at or has the focus.
 *
 * @param link - The link with the logo in it.
 */
export function arrow(link: HTMLElement): void {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const parts = Object.entries(shapes).map(([name, { logo, arrow: end }]) => ({
    path: link.querySelector(`.${name}`),
    logo,
    end,
  }));
  const view = { part: 0, asked: 0 };
  // From now on the styles do not decide it, or the word would be there a frame too early.
  link.style.setProperty('--part', '0');

  const go = (goal: 0 | 1): void => {
    cancelAnimationFrame(view.asked);
    const { part: first } = view;
    const from = performance.now();
    const step = (now: number): void => {
      const at = calm.matches ? 1 : Math.min(Math.max((now - from) / cfg.time, 0), 1);
      view.part = first + (goal - first) * (1 - (1 - at) ** cfg.ease);
      // The word slides by this, see `brand.css`.
      link.style.setProperty('--part', String(view.part));
      for (const { path, logo, end } of parts) {
        path?.setAttribute('d', mix(logo, end, view.part));
      }
      if (at < 1) {
        view.asked = requestAnimationFrame(step);
      }
    };
    view.asked = requestAnimationFrame(step);
  };
  // The same rule as in the styles, so that the word and the arrow always agree.
  const look = (): void => {
    go(link.matches(':is(:hover, :focus-visible, :active)') ? 1 : 0);
  };
  for (const event of ['pointerenter', 'pointerleave', 'pointerdown', 'focus', 'blur']) {
    link.addEventListener(event, look);
  }
}

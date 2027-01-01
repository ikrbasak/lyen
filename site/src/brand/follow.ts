// The one thing with a color on the brand page. It goes from socket to socket while the page is read:
// it leaves one, waits at the side so that it covers no words, and enters the next.

const cfg = {
  /** How far from the middle of the window a socket is when the piece leaves or has arrived. */
  hold: 0.24,
  /** The way to the side and back takes a third of all at most, and this much of the window. */
  out: 0.34,
  back: 0.66,
  quick: 0.3,
  half: 0.5,
  /** Its size at the side, as a part of the room there. */
  small: 0.42,
  most: 22,
  /** The round corner of the logo: 12 of 32. */
  round: 0.375,
  /** How much of the way in is enough to call a socket full. */
  near: 0.97,
} as const;

type Box = {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
};
type Stop = {
  readonly one: HTMLElement;
  readonly box: Box;
  readonly from: number;
  readonly to: number;
};

function between(one: number, two: number, part: number): number {
  return one + (two - one) * part;
}

// The same as `3 * part ** 2 - 2 * part ** 3`, for a soft start and end.
function soft(part: number): number {
  const at = Math.min(Math.max(part, 0), 1);
  return at * at * (1 + (1 - at) + (1 - at));
}

function mix(one: Box, two: Box, part: number): Box {
  return {
    left: between(one.left, two.left, part),
    top: between(one.top, two.top, part),
    width: between(one.width, two.width, part),
    height: between(one.height, two.height, part),
  };
}

// Where the piece waits: in the empty room beside the text.
function rest(): Box {
  const main = document.querySelector('main');
  const room = main ? Number(getComputedStyle(main).paddingLeft.replace('px', '')) : cfg.most;
  const size = Math.min(room * cfg.small, cfg.most);
  return {
    left: (room - size) * cfg.half,
    top: scrollY + (innerHeight - size) * cfg.half,
    width: size,
    height: size,
  };
}

// Where the piece is on its way from one socket to the next.
function travel(one: Stop, side: Box, two: Stop, way: number): Box {
  const turn = Math.min(cfg.out, (innerHeight * cfg.quick) / (two.from - one.to));
  return way < cfg.half
    ? mix(one.box, side, soft(way / turn))
    : mix(side, two.box, soft((way - 1 + turn) / turn));
}

function measure(list: readonly HTMLElement[]): readonly Stop[] {
  const high = innerHeight;
  const end = document.documentElement.scrollHeight - high;
  const all = list.map((one) => {
    const { left, top, width, height } = one.getBoundingClientRect();
    const box = { left: left + scrollX, top: top + scrollY, width, height };
    // The first and the last socket may never get to the middle.
    const at = Math.min(Math.max(box.top + height * cfg.half - high * cfg.half, 0), end);
    return { one, box, at };
  });
  return all.map(({ one, box, at }, index) => {
    const before = all[index - 1]?.at ?? Number.NEGATIVE_INFINITY;
    const after = all[index + 1]?.at ?? Number.POSITIVE_INFINITY;
    // Sockets close to each other share the way between them.
    const near = high * cfg.hold;
    const from = Math.max(at - near, between(before, at, cfg.back));
    const to = Math.min(at + near, between(at, after, cfg.out));
    return {
      one,
      box,
      from: index === 0 ? Number.NEGATIVE_INFINITY : from,
      to: index === all.length - 1 ? Number.POSITIVE_INFINITY : to,
    };
  });
}

/**
 * Lets the piece follow the reader. People who want less motion see it in each socket instead.
 *
 * @param piece - What moves.
 */
export function follow(piece: HTMLElement): void {
  const root = document.documentElement;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const list = [...document.querySelectorAll<HTMLElement>('[data-slot]')];
  let stops: readonly Stop[] = [];
  let asked = 0;

  const draw = (): void => {
    asked = 0;
    const next = stops.findIndex(({ from }) => scrollY < from);
    const index = (next === -1 ? stops.length : next) - 1;
    const here = stops[index];
    if (!here) {
      return;
    }
    const there = stops[index + 1];
    const way = there ? (scrollY - here.to) / (there.from - here.to) : 0;
    const side = rest();
    const isOut = way > 0 && there !== undefined;
    const box = isOut ? travel(here, side, there, way) : here.box;
    const last = way > cfg.near ? there?.one : undefined;
    const near = isOut ? last : here.one;
    for (const one of list) {
      one.toggleAttribute('data-full', one === near);
    }
    const tone =
      near?.dataset.slot === 'paper' ||
      (isOut && there.one.dataset.slot === 'paper' && way > cfg.back);
    piece.toggleAttribute('data-deep', tone);
    Object.assign(piece.style, {
      translate: `${box.left}px ${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
      borderEndStartRadius: `${Math.min(box.width, box.height) * cfg.round}px`,
    });
    piece.toggleAttribute('data-gone', near?.dataset.gone !== undefined);
  };
  const ask = (): void => {
    asked ||= requestAnimationFrame(draw);
  };
  const fit = (): void => {
    root.toggleAttribute('data-live', !calm.matches);
    stops = calm.matches ? [] : measure(list);
    ask();
  };

  addEventListener('scroll', ask, { passive: true });
  calm.addEventListener('change', fit);
  const watch = new ResizeObserver(fit);
  for (const one of [document.body, ...list]) {
    watch.observe(one);
  }
  document.addEventListener('slot', fit);
  document.fonts.addEventListener('loadingdone', fit);
}

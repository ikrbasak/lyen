// The rose piece of the brand page. It goes from socket to socket while the page is read:
// it snaps into one that comes up, stays while that is read, and goes straight to the next.
//
// The whole way is worked out once, and the browser moves the piece together with the page. No script
// runs while it scrolls, so the two can never be a frame apart.

import { cut, inks } from '#src/brand/ink';
import type { Area } from '#src/brand/ink';
import type { Seat } from '#src/brand/seat';

const cfg = {
  /** A socket holds the piece around this height of the window, and so far above and below it: from
      80% of the height to 50%. Both are parts of the height. */
  rest: 0.65,
  reach: 0.15,
  /** Sockets that are close to each other hold it for less, so that it has time to get across. */
  share: 0.25,
  /** The first one is at the top of the page, so it lets go after this much. */
  first: 0.1,
  half: 0.5,
  /** The part of a way in which it takes the shape of a socket, and its size in between. */
  stretch: 0.4,
  most: 22,
  /** It starts and stops within this part of the window, or it would leave the window on a long way. */
  ramp: 0.2,
  /** So many points draw a way. */
  points: 96,
  time: 1000,
} as const;

/** A place in the window: the middle of the piece from the top left, and its size. */
type Box = {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
};
type Stop = { readonly one: HTMLElement; readonly box: Box };
type Point = { readonly scroll: number; readonly box: Box };
/** Where the piece is on the page once so much was scrolled. */
type Spot = { readonly scroll: number; readonly area: Area };
type Parts = {
  readonly piece: HTMLElement;
  readonly words: readonly HTMLElement[];
  readonly ways: Map<HTMLElement, Animation>;
};
type Hold = { readonly stop: Stop; readonly from: number; readonly to: number };

// From 0 to 1 with a soft start and end. The same as `3 * part ** 2 - 2 * part ** 3`.
function soft(part: number): number {
  return part * part * (1 + (1 - part) + (1 - part));
}

// From 0 to 1: faster until `ramp`, then evenly, and slower at the end.
function go(part: number, ramp: number): number {
  const speed = 1 / (1 - ramp);
  const edge = Math.min(part, 1 - part, ramp);
  const near = (speed * edge * edge) / (ramp + ramp);
  const way = near + speed * Math.max(Math.min(part, 1 - part) - ramp, 0);
  return part > cfg.half ? 1 - way : way;
}

// Where a socket is in the window once the page was scrolled.
function seen({ box }: Stop, scroll: number): Box {
  return { ...box, top: box.top - scroll };
}

function measure(list: readonly HTMLElement[]): readonly Stop[] {
  return list.map((one) => {
    const { left, top, width, height } = one.getBoundingClientRect();
    const box = {
      left: left + scrollX + width * cfg.half,
      top: top + scrollY + height * cfg.half,
      width,
      height,
    };
    return { one, box };
  });
}

// When the piece is in which socket.
function plan(stops: readonly Stop[], end: number): readonly Hold[] {
  const reach = (one: Stop, two: Stop | undefined): number =>
    two
      ? Math.min(Math.abs(two.box.top - one.box.top) * cfg.share, innerHeight * cfg.reach)
      : innerHeight * cfg.reach;
  const first = (stop: Stop, before: Stop | undefined): number => {
    if (!before) {
      return 0;
    }
    const at = stop.box.top - innerHeight * cfg.rest - reach(stop, before);
    return Math.min(Math.max(at, 0), end);
  };
  return stops.map((stop, index) => {
    const before = stops[index - 1];
    const after = stops[index + 1];
    const at = stop.box.top - innerHeight * cfg.rest;
    const last = Math.max(at + reach(stop, after), before ? 0 : innerHeight * cfg.first);
    return {
      stop,
      from: first(stop, before),
      to: after ? Math.min(last, end) : end,
    };
  });
}

// The way from one socket to the next: straight, and at rest on the page at both ends, so that there
// is no jolt. It is a small square in between, whatever it was pulled into, so that it covers little.
// A short way leaves no time for that.
function between(one: Hold, two: Hold): readonly Point[] {
  const [from, to] = [one.stop.box, two.stop.box];
  const long = Math.min((two.from - one.to) / innerHeight, 1);
  const ramp = Math.min((innerHeight * cfg.ramp) / Math.abs(to.top - from.top), cfg.half);
  return Array.from({ length: cfg.points + 1 }, (_none, index) => {
    const part = index / cfg.points;
    const at = go(part, ramp);
    const mix = (first: number, next: number): number => first + (next - first) * at;
    const [width, height] = [mix(from.width, to.width), mix(from.height, to.height)];
    const own = soft(Math.min(part / cfg.stretch, (1 - part) / cfg.stretch, 1)) * long;
    const side = Math.min(Math.sqrt(width * height), cfg.most);
    const scroll = one.to + (two.from - one.to) * part;
    return {
      scroll,
      box: {
        left: mix(from.left, to.left),
        top: mix(from.top, to.top) - scroll,
        width: width + (side - width) * own,
        height: height + (side - height) * own,
      },
    };
  });
}

// The corner of a box, where its middle was known.
function area({ left, top, width, height }: Box): Area {
  return { left: left - width * cfg.half, top: top - height * cfg.half, width, height };
}

// Every place of the piece on the page, in order.
function places(holds: readonly Hold[]): readonly Spot[] {
  return holds.flatMap((hold, index) => {
    const next = holds[index + 1];
    const { stop, from, to } = hold;
    const points = [
      ...[from, to].map((scroll) => ({ scroll, box: seen(stop, scroll) })),
      ...(next ? between(hold, next) : []),
    ];
    return points.map(({ scroll, box }) => ({
      scroll,
      area: area({ ...box, top: box.top + scroll }),
    }));
  });
}

// Whether the browser can move the piece with the page by itself.
function isLinked(): boolean {
  return 'ScrollTimeline' in globalThis;
}

// Starts the way, or changes the one that runs already, which then goes on without a gap.
function play(piece: HTMLElement, list: Keyframe[], way: Animation | undefined): Animation {
  if (way?.effect instanceof KeyframeEffect) {
    way.effect.setKeyframes(list);
    return way;
  }
  const timeline = isLinked()
    ? { timeline: new ScrollTimeline({ source: document.documentElement }) }
    : { duration: cfg.time };
  const made = piece.animate(list, { fill: 'both', ...timeline });
  if (!isLinked()) {
    made.pause();
  }
  return made;
}

// Ties the piece, and the cut of each word, to how far the page is scrolled.
function lay(
  { piece, words, ways }: Parts,
  { holds, end, base }: { holds: readonly Hold[]; end: number; base: number },
): void {
  const part = (scroll: number): number => Math.min(Math.max(scroll / end, 0), 1);
  const way = places(holds).map(({ scroll, area: one }) => ({
    offset: part(scroll),
    one,
  }));
  const moves = way.map(({ offset, one: { left, top, width, height } }) => ({
    offset,
    transform: `translate(${left}px, ${top}px) scale(${width / base}, ${height / base})`,
  }));
  ways.set(piece, play(piece, moves, ways.get(piece)));
  const skin = piece.querySelector('i');
  if (skin) {
    // The rose gets darker while it is in the page that turns into paper, and lighter on its way out.
    const colors = holds.flatMap(({ stop, from, to }) =>
      [from, to].map((scroll) => ({
        offset: part(scroll),
        backgroundColor:
          stop.one.dataset.slot === 'paper' && scroll === to ? 'var(--dark)' : 'var(--rose)',
      })),
    );
    ways.set(skin, play(skin, colors, ways.get(skin)));
  }
  for (const { one: word, box } of measure(words)) {
    const own = area(box);
    const cuts = way.map(({ offset, one }) => ({
      offset,
      clipPath: cut(own, one),
    }));
    ways.set(word, play(word, cuts, ways.get(word)));
  }
}

/**
 * Lets the piece follow the reader. People who want less motion see it in each socket instead.
 *
 * @param piece - What moves.
 * @param seat - Where it goes from its last socket, in small squares.
 */
export function follow(piece: HTMLElement, seat?: Seat): void {
  const root = document.documentElement;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const view: {
    holds: readonly Hold[];
    end: number;
    base: number;
  } = { holds: [], end: 1, base: 1 };
  // How far the page is scrolled from where the last socket lets go, to the end.
  const last = (): number => {
    const stop = view.holds.at(-1)?.stop;
    const from = stop ? stop.box.top - innerHeight * (cfg.rest - cfg.reach) : view.end;
    return Math.min(Math.max((scrollY - from) / Math.max(view.end - from, 1), 0), 1);
  };
  const words = inks();
  const ways = new Map<HTMLElement, Animation>();
  const held = (): Stop | undefined =>
    view.holds.find(({ from, to }) => scrollY >= from && scrollY <= to)?.stop;

  // Which socket is full. This changes only when the piece comes or goes.
  const mark = (): void => {
    if (!isLinked()) {
      for (const way of ways.values()) {
        way.currentTime = (scrollY / view.end) * cfg.time;
      }
    }
    const stop = view.holds.at(-1)?.stop;
    const part = seat ? last() : 0;
    seat?.(stop && area(stop.box), part);
    const near = part > 0 ? undefined : held()?.one;
    piece.toggleAttribute('data-apart', part > 0);
    for (const one of document.querySelectorAll('[data-slot]')) {
      one.toggleAttribute('data-full', one === near);
    }
    piece.toggleAttribute('data-blink', near?.dataset.slot === 'blink');
    piece.toggleAttribute('data-gone', near?.dataset.gone !== undefined);
  };
  const fit = (): void => {
    root.toggleAttribute('data-live', !calm.matches);
    if (calm.matches) {
      for (const way of ways.values()) {
        way.cancel();
      }
      ways.clear();
      view.holds = [];
      seat?.(undefined, 1);
      return;
    }
    view.end = Math.max(root.scrollHeight - innerHeight, 1);
    const stops = measure([...document.querySelectorAll<HTMLElement>('[data-slot]')]);
    view.base = Math.max(...stops.map(({ box }) => box.width));
    view.holds = plan(stops, view.end);
    piece.style.setProperty('--base', `${view.base}px`);
    lay({ piece, words, ways }, view);
    mark();
  };
  addEventListener('scroll', mark, { passive: true });
  calm.addEventListener('change', fit);
  const watch = new ResizeObserver(fit);
  for (const one of [document.body, ...document.querySelectorAll('[data-slot]')]) {
    watch.observe(one);
  }
  document.addEventListener('slot', fit);
  document.fonts.addEventListener('loadingdone', fit);
}

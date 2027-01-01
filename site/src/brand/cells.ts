// The first picture: the mark in small squares. They gather when the page opens, make room for the
// pointer, and come apart when the page is scrolled on. Light goes over them in a slow wave.

import { advance, lay, soft } from '#src/brand/field';
import { points } from '#src/brand/points';

const cfg = {
  /** A sharp screen gets more pixels, but not more than it needs. */
  most: 2,
  /** One of 60 in a second, in milliseconds, and how many of them one step makes up for. */
  frame: 16.67,
  frames: 2,
  second: 1000,
  /** How fast they come apart: a little before the picture is out of the window. */
  speed: 1.15,
  /** Where the pointer is when there is none. */
  away: -1_000_000,
} as const;

/**
 * Shows the mark in squares. People who want less motion see it whole and at rest.
 *
 * @param canvas - Where it is drawn. Without WebGL the mark below it stays.
 * @param place - Where the mark is.
 */
export function cells(canvas: HTMLCanvasElement, place: HTMLElement): void {
  const pen = points(canvas);
  if (!pen) {
    return;
  }
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const nowhere: { left: number; top: number } = { left: cfg.away, top: cfg.away };
  const start = performance.now();
  const view = { field: lay(canvas, place), pointer: nowhere, last: start, frame: 0, isSeen: true };
  const scale = Math.min(devicePixelRatio, cfg.most);
  const paint = (time: number): void => {
    const { top, left, height } = canvas.getBoundingClientRect();
    const passed = (time - view.last) / cfg.frame;
    view.last = time;
    const now = {
      time: (time - start) / cfg.second,
      frames: Math.min(Math.max(passed, 0), cfg.frames),
      gone: calm.matches ? 0 : soft((-top / height) * cfg.speed),
      pointer: { left: view.pointer.left - left, top: view.pointer.top - top },
      isCalm: calm.matches,
    };
    advance(view.field, calm.matches ? { ...now, time: 0, pointer: nowhere } : now);
    pen(view.field.list, scale);
  };
  const loop = (time: number): void => {
    paint(time);
    view.frame = view.isSeen && !calm.matches ? requestAnimationFrame(loop) : 0;
  };
  const wake = (): void => {
    cancelAnimationFrame(view.frame);
    view.frame = requestAnimationFrame(loop);
  };
  new ResizeObserver(() => {
    view.field = lay(canvas, place);
    canvas.width = Math.round(view.field.width * scale);
    canvas.height = Math.round(view.field.height * scale);
    wake();
  }).observe(canvas);
  new IntersectionObserver(([entry]) => {
    view.isSeen = entry?.isIntersecting === true;
    if (view.isSeen) {
      wake();
    }
  }).observe(canvas);
  calm.addEventListener('change', wake);
  addEventListener('pointermove', ({ pointerType, clientX, clientY }) => {
    if (pointerType !== 'touch') {
      view.pointer = { left: clientX, top: clientY };
    }
  });
  document.documentElement.addEventListener('pointerleave', () => {
    view.pointer = nowhere;
  });
  canvas.addEventListener('webglcontextlost', () => {
    delete canvas.parentElement?.dataset.cells;
  });
  if (canvas.parentElement) {
    canvas.parentElement.dataset.cells = '';
  }
}

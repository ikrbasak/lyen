// The first picture: the mark in small squares. They grow one after the other when the page opens, and
// shrink in the same order when it is scrolled on. Light goes over them in a slow wave.

import { lay, light } from '#src/brand/field';
import { points } from '#src/brand/points';

const cfg = {
  /** A sharp screen gets more pixels, but not more than it needs. */
  most: 2,
  second: 1000,
} as const;

/**
 * Shows the mark in squares. People who want less motion see it at rest.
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
  const start = performance.now();
  const view = { field: lay(canvas, place), frame: 0, isSeen: true };
  const scale = Math.min(devicePixelRatio, cfg.most);
  const loop = (time: number): void => {
    const { top, height } = canvas.getBoundingClientRect();
    const isCalm = calm.matches;
    light(view.field, {
      time: isCalm ? 0 : (time - start) / cfg.second,
      gone: isCalm ? 0 : Math.min(Math.max(-top / height, 0), 1),
      isCalm,
    });
    pen(view.field.list, scale);
    view.frame = view.isSeen && !isCalm ? requestAnimationFrame(loop) : 0;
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
  canvas.addEventListener('webglcontextlost', () => {
    delete canvas.parentElement?.dataset.cells;
  });
  if (canvas.parentElement) {
    canvas.parentElement.dataset.cells = '';
  }
}

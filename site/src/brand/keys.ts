// The keys of the brand page. They do the same as in the documentation.
const cfg = { near: 8, pair: 1000 } as const;

function chapter(step: 1 | -1): void {
  const list = [...document.querySelectorAll<HTMLElement>('main h1, main h2')].map((one) => ({
    one,
    at: (one.closest('section') ?? one).getBoundingClientRect().top,
  }));
  const found =
    step === 1 ? list.find(({ at }) => at > cfg.near) : list.findLast(({ at }) => at < -cfg.near);
  if (found) {
    (found.one.closest('section') ?? found.one).scrollIntoView();
    found.one.tabIndex = -1;
    found.one.focus({ preventScroll: true });
  }
}

/**
 * Makes `j`, `k` and `g h` work, and lights up each key that is pressed.
 *
 * @param home - Where `g h` leads.
 */
export function keys(home: string): void {
  let first = 0;
  document.querySelector('[data-next]')?.addEventListener('click', () => {
    chapter(1);
  });
  document.addEventListener('keydown', (event) => {
    const { key, metaKey, ctrlKey, altKey, timeStamp, target } = event;
    document
      .querySelector(`[data-key="${CSS.escape(key.toLowerCase())}"]`)
      ?.toggleAttribute('data-down', true);
    if (
      metaKey ||
      ctrlKey ||
      altKey ||
      (target instanceof HTMLElement && target.matches('input'))
    ) {
      return;
    }
    if (key === 'j') {
      chapter(1);
    } else if (key === 'k') {
      chapter(-1);
    } else if (key === 'g') {
      first = timeStamp;
    } else if (key === 'h' && timeStamp - first < cfg.pair) {
      location.assign(home);
    }
  });
  document.addEventListener('keyup', () => {
    for (const one of document.querySelectorAll<HTMLElement>('[data-down]')) {
      delete one.dataset.down;
    }
  });
}

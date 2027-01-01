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

/** Makes `j` and `k` work, and `g` with a second key, which leads to another page. */
export function keys(): void {
  // Where each second key leads, such as `h /lyen/`.
  const pages = new Map(
    (document.documentElement.dataset.pages ?? '').split(',').map((one): [string, string] => {
      const [key = '', page = ''] = one.split(' ');
      return [key, page];
    }),
  );
  let first = Number.NEGATIVE_INFINITY;
  document.addEventListener('keydown', (event) => {
    const { key, metaKey, ctrlKey, altKey, timeStamp, target } = event;
    if (
      metaKey ||
      ctrlKey ||
      altKey ||
      (target instanceof HTMLElement && target.matches('input'))
    ) {
      return;
    }
    const page = timeStamp - first < cfg.pair ? pages.get(key) : undefined;
    first = Number.NEGATIVE_INFINITY;
    if (page !== undefined) {
      location.assign(page);
    } else if (key === 'j') {
      chapter(1);
    } else if (key === 'k') {
      chapter(-1);
    } else if (key === 'g') {
      first = timeStamp;
    }
  });
}

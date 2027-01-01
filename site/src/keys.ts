// The keys of the site. It runs in the browser.
import { all, hide, tips, types, walk } from '#src/tips';

const cfg = {
  /** How long the second key of a pair may take, in milliseconds. */
  pair: 1000,
  /** How long a short message stays, in milliseconds. */
  said: 1800,
  /** How far a heading is from the top once it was jumped to, in pixels. */
  near: 8,
} as const;

// The second key after `g`, and the place in the attributes of `<key-map>`.
const places = new Map([
  ['g', 'guide'],
  ['e', 'examples'],
  ['r', 'reference'],
  ['h', 'home'],
]);

// People who write, or have a menu open, do not want to jump.
function busy({ target }: KeyboardEvent): boolean {
  return (
    (target instanceof HTMLElement &&
      (target.isContentEditable || target.matches('input, textarea, select'))) ||
    document.querySelector('dialog[open]') !== null
  );
}

// In the search, arrows go through the results, and Enter opens the first one.
function seek(event: KeyboardEvent): void {
  const { key, target } = event;
  const box = document.querySelector('site-search dialog[open]');
  const input = box?.querySelector('input');
  const links = box ? all('.pagefind-ui__result-link', box) : [];
  if (!input || links.length === 0) {
    return;
  }
  const at = target instanceof HTMLElement ? links.indexOf(target) : -1;
  if (key === 'Enter' && target === input) {
    event.preventDefault();
    links[0]?.click();
  } else if (key === 'ArrowDown' || key === 'ArrowUp') {
    event.preventDefault();
    const next = at + (key === 'ArrowDown' ? 1 : -1);
    const found = next < 0 ? input : links[Math.min(next, links.length - 1)];
    found?.focus();
  }
}

function heading(step: 1 | -1): void {
  const { scrollPaddingTop: space } = getComputedStyle(document.documentElement);
  const top = Number(space.replace('px', ''));
  const list = all('main :is(h1, h2, h3, h4)[id]').map((one) => ({
    one,
    at: one.getBoundingClientRect().top - top,
  }));
  const found =
    step === 1 ? list.find(({ at }) => at > cfg.near) : list.findLast(({ at }) => at < -cfg.near);
  if (found) {
    found.one.tabIndex = -1;
    found.one.scrollIntoView();
    // The next Tab goes on from here.
    found.one.focus({ preventScroll: true });
  }
}

// The page as an agent reads it. The first page has none, so it gives the list of all pages.
async function markdown(): Promise<string> {
  const file = document.querySelector<HTMLElement>('page-actions')?.dataset.file;
  const res = await fetch(file ?? '/lyen/llms.txt');
  return res.text();
}

class KeyMap extends HTMLElement {
  readonly #stop = new AbortController();
  #first = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  connectedCallback(): void {
    const { signal } = this.#stop;
    this.querySelector('button')?.addEventListener('click', () => {
      this.#help();
    });
    document.addEventListener(
      'keydown',
      (event) => {
        this.#press(event);
      },
      { signal },
    );
  }

  disconnectedCallback(): void {
    this.#stop.abort();
  }

  #help(): void {
    hide();
    this.querySelector('dialog')?.showModal();
  }

  async #copy(done: string, from: () => Promise<string>): Promise<void> {
    const said = this.querySelector('.said');
    let text = done;
    try {
      await navigator.clipboard.writeText(await from());
    } catch {
      text = 'Could not copy';
    }
    said?.replaceChildren(text);
    clearTimeout(this.#timer);
    this.#timer = globalThis.setTimeout(() => said?.replaceChildren(), cfg.said);
  }

  #go(place: string): void {
    const to = this.dataset[place];
    if (to !== undefined) {
      location.assign(to);
    }
  }

  #press(event: KeyboardEvent): void {
    const { key, metaKey, ctrlKey, altKey, timeStamp } = event;
    if (key === 'Escape') {
      hide();
    }
    if (metaKey || ctrlKey || altKey || busy(event)) {
      seek(event);
      return;
    }
    if (timeStamp - this.#first < cfg.pair && places.has(key)) {
      this.#first = 0;
      this.#go(places.get(key) ?? 'home');
      return;
    }
    const acts = new Map<string, () => void>([
      [
        'g',
        (): void => {
          this.#first = timeStamp;
        },
      ],
      [
        '?',
        (): void => {
          this.#help();
        },
      ],
      [
        'j',
        (): void => {
          heading(1);
        },
      ],
      [
        'k',
        (): void => {
          heading(-1);
        },
      ],
      [
        'n',
        (): void => {
          this.#go('next');
        },
      ],
      [
        'p',
        (): void => {
          this.#go('before');
        },
      ],
      [
        'c',
        (): void => {
          void this.#copy('Copied as Markdown', markdown);
        },
      ],
      [
        'u',
        (): void => {
          void this.#copy('Copied the address', async () => location.href);
        },
      ],
      ['t', types],
    ]);
    const act = acts.get(key);
    if (act) {
      event.preventDefault();
      act();
    } else {
      walk(event);
    }
  }
}

/** Makes the keys work, and shows the types. Call it once for each page. */
export function listen(): void {
  customElements.define('key-map', KeyMap);
  tips();
}

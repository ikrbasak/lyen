// The parts of the brand page that answer: the piece that comes out, the colors, the weight of the
// type, the run, and how much this page has shifted.
import { squares } from '#src/brand/squares';

const cfg = {
  frame: 16.67,
  said: 1800,
  places: 3,
} as const;

function text(place: string, words: string): void {
  document.querySelector(place)?.replaceChildren(words);
}

function take(): void {
  for (const button of document.querySelectorAll<HTMLElement>('[data-take]')) {
    button.addEventListener('click', () => {
      const isOut = button.toggleAttribute('data-gone');
      button.setAttribute('aria-pressed', String(!isOut));
      document.dispatchEvent(new Event('slot'));
    });
  }
}

const shown: { timer?: ReturnType<typeof setTimeout> } = {};

async function put(name: string, value: string): Promise<void> {
  let said = `${name} is copied`;
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    said = 'Could not copy';
  }
  text('.said', said);
  clearTimeout(shown.timer);
  shown.timer = globalThis.setTimeout(() => {
    text('.said', '');
  }, cfg.said);
}

function copy(): void {
  for (const button of document.querySelectorAll<HTMLElement>('[data-copy]')) {
    const { copy: value = '', name = '' } = button.dataset;
    button.addEventListener('click', () => {
      void put(name, value);
    });
    // The squares of a color light up with its name.
    const mark = (isOn: boolean): void => {
      document.querySelector('.wall')?.toggleAttribute('data-some', isOn);
      for (const one of document.querySelectorAll(`.wall [data-of="${name}"]`)) {
        one.toggleAttribute('data-lit', isOn);
      }
    };
    for (const [event, isOn] of [
      ['pointerenter', true],
      ['focus', true],
      ['pointerleave', false],
      ['blur', false],
    ] as const) {
      button.addEventListener(event, () => {
        mark(isOn);
      });
    }
  }
}

function weigh(): void {
  const input = document.querySelector<HTMLInputElement>('.weight input');
  input?.addEventListener('input', () => {
    document.querySelector<HTMLElement>('.specimen')?.style.setProperty('--weight', input.value);
    text('.weight output', input.value);
    document.dispatchEvent(new Event('slot'));
  });
}

function run(done: () => void): void {
  text('[data-answer]', 'Running on your device, in a thread of its own. The page stays free.');
  const worker = new Worker(new URL('bench.ts', import.meta.url), { type: 'module' });
  const end = (words: string): void => {
    text('[data-answer]', words);
    worker.terminate();
    done();
  };
  worker.addEventListener('message', ({ data }: MessageEvent<{ time: number }>) => {
    const runs = Math.floor(cfg.frame / data.time);
    squares(runs);
    end(
      `${runs.toLocaleString('en')} runs fit in one frame here. One takes ${data.time.toFixed(cfg.places)} ms, the median of five rounds. Each square below is a run.`,
    );
  });
  worker.addEventListener('error', () => {
    end('This browser could not run it.');
  });
}

// It runs on a click, one at a time, and only while the piece is in the square. For less motion the
// piece does not travel, and each square is always full.
function race(): void {
  const button = document.querySelector<HTMLElement>('[data-run]');
  if (!button) {
    return;
  }
  const root = document.documentElement;
  const state = { isBusy: false };
  const isReady = (): boolean =>
    !state.isBusy && ('full' in button.dataset || !('live' in root.dataset));
  const tell = (): void => {
    button.ariaDisabled = String(!isReady());
  };
  button.addEventListener('click', () => {
    if (!isReady()) {
      return;
    }
    state.isBusy = true;
    tell();
    run(() => {
      state.isBusy = false;
      tell();
    });
  });
  const watch = new MutationObserver(tell);
  watch.observe(button, { attributeFilter: ['data-full'] });
  watch.observe(root, { attributeFilter: ['data-live'] });
  tell();
}

function shift(): void {
  let sum = 0;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      // What a reader causes, such as with the weight of the type, does not count.
      const isOwn = 'hadRecentInput' in entry && entry.hadRecentInput === true;
      if (!isOwn && 'value' in entry && typeof entry.value === 'number') {
        sum += entry.value;
      }
    }
    text('[data-shift]', sum === 0 ? '0' : sum.toFixed(cfg.places));
  }).observe({ type: 'layout-shift', buffered: true });
}

/** Makes all of it work. Call it once. */
export function parts(): void {
  take();
  copy();
  weigh();
  race();
  if (PerformanceObserver.supportedEntryTypes.includes('layout-shift')) {
    shift();
  } else {
    text('[data-shift]', 'an amount that this browser does not tell');
  }
}

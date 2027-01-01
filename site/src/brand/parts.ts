// The parts of the brand page that answer: the piece that comes out, the colors, the weight of the
// type, the run, and what the browser knows about this page.
const cfg = {
  frame: 16.67,
  said: 1800,
  kilo: 1000,
  /** A square in the picture of a frame, with its gap, in pixels. */
  cell: { most: 14, least: 3, gap: 0.3 },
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
    document.querySelector<HTMLElement>('.specimen')?.style.setProperty('font-weight', input.value);
    text('.weight output', input.value);
    document.dispatchEvent(new Event('slot'));
  });
}

// One white square for each run that fits into a frame.
function picture(runs: number): void {
  const canvas = document.querySelector('canvas');
  const pen = canvas?.getContext('2d');
  if (!canvas || !pen) {
    return;
  }
  const { clientWidth: width, clientHeight: height } = canvas;
  canvas.width = width * devicePixelRatio;
  canvas.height = height * devicePixelRatio;
  pen.scale(devicePixelRatio, devicePixelRatio);
  const { most, least, gap } = cfg.cell;
  const cell = Math.max(Math.min(Math.sqrt((width * height) / runs), most), least);
  const row = Math.floor(width / cell);
  pen.fillStyle = getComputedStyle(canvas).color;
  for (let index = 0; index < runs; index += 1) {
    const side = cell * (1 - gap);
    pen.fillRect((index % row) * cell, Math.floor(index / row) * cell, side, side);
  }
}

function race(): void {
  const button = document.querySelector<HTMLButtonElement>('[data-run]');
  button?.addEventListener('click', () => {
    button.disabled = true;
    text('[data-answer]', 'Running on your device, in a thread of its own. The page stays free.');
    const worker = new Worker(new URL('bench.ts', import.meta.url), { type: 'module' });
    const end = (words: string): void => {
      text('[data-answer]', words);
      button.disabled = false;
      worker.terminate();
    };
    worker.addEventListener('message', ({ data }: MessageEvent<{ time: number }>) => {
      const runs = Math.floor(cfg.frame / data.time);
      picture(runs);
      end(
        `${runs.toLocaleString('en')} runs fit in one frame here. One takes ${data.time.toFixed(cfg.places)} ms, the median of five rounds. Each square below is a run.`,
      );
    });
    worker.addEventListener('error', () => {
      end('This browser could not run it.');
    });
  });
}

function page(): void {
  const all = [
    ...performance.getEntriesByType('navigation'),
    ...performance.getEntriesByType('resource'),
  ].filter((one) => one instanceof PerformanceResourceTiming);
  const size = all.reduce((sum, { encodedBodySize }) => sum + encodedBodySize, 0) / cfg.kilo;
  text(
    '[data-page]',
    `This page took ${all.length} requests and ${Math.round(size)} kB, fonts included.`,
  );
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
  addEventListener('load', page);
  if (PerformanceObserver.supportedEntryTypes.includes('layout-shift')) {
    shift();
  } else {
    text('[data-shift]', 'an amount that this browser does not tell');
  }
}

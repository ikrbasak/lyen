// The parts of the brand page that answer: the colors, and the weight of the type.
const cfg = { said: 1800 } as const;

function text(place: string, words: string): void {
  document.querySelector(place)?.replaceChildren(words);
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
    const { copy: value = '', name = '', role } = button.dataset;
    button.addEventListener('click', () => {
      void put(name, value);
    });
    // The squares of a color light up with its name, on both pages.
    const mark = (isOn: boolean): void => {
      for (const one of document.querySelectorAll('.wall')) {
        one.toggleAttribute('data-some', isOn && role !== undefined);
      }
      for (const one of document.querySelectorAll(`.wall [data-of="${role}"]`)) {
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

/** Makes all of it work. Call it once. */
export function parts(): void {
  copy();
  weigh();
}

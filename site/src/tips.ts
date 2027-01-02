// The types that code shows. `scripts/types.ts` puts them in the attribute `data-type`.

// The space between a name and its type, and to the edges of the window, in pixels.
const cfg = { space: 8 } as const;

/**
 * Finds elements.
 *
 * @param what - A selector.
 * @param from - Where to look. The whole page by default.
 * @returns All that fit, in order.
 */
export function all(what: string, from: ParentNode = document): readonly HTMLElement[] {
  return [...from.querySelectorAll<HTMLElement>(what)];
}

const tip = document.createElement('div');
tip.className = 'type-tip';
tip.id = 'type-tip';
tip.popover = 'manual';
tip.setAttribute('role', 'tooltip');

const now: { shown?: HTMLElement | undefined } = {};

/** Hides the type that is shown. */
export function hide(): void {
  now.shown?.classList.remove('is-shown');
  now.shown = undefined;
  if (tip.isConnected && tip.matches(':popover-open')) {
    tip.hidePopover();
  }
}

function show(name: HTMLElement): void {
  if (now.shown === name) {
    return;
  }
  hide();
  const [type = '', ...about] = (name.dataset.type ?? '').split('\n\n');
  const code = document.createElement('code');
  code.textContent = type;
  const text = document.createElement('p');
  text.textContent = about.join(' ').replaceAll('`', '');
  tip.replaceChildren(code, ...(about.length > 0 ? [text] : []));
  if (!tip.isConnected) {
    document.body.append(tip);
  }
  now.shown = name;
  name.classList.add('is-shown');
  tip.showPopover();
  const at = name.getBoundingClientRect();
  const { width, height } = tip.getBoundingClientRect();
  const left = Math.min(at.left, innerWidth - width - cfg.space);
  const isAbove = at.bottom + height + cfg.space > innerHeight && at.top > height;
  tip.style.left = `${Math.max(left, cfg.space)}px`;
  tip.style.top = `${isAbove ? at.top - height - cfg.space : at.bottom + cfg.space}px`;
}

/**
 * Goes through the names of the code that has the focus, with the arrow keys.
 *
 * @param event - The key.
 */
export function walk(event: KeyboardEvent): void {
  const { target, key } = event;
  const block = target instanceof HTMLElement ? target.closest('pre') : undefined;
  if (!block || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) {
    return;
  }
  const names = all('[data-type]', block);
  const at = now.shown ? names.indexOf(now.shown) : -1;
  const next = new Map([
    ['ArrowRight', Math.min(at + 1, names.length - 1)],
    ['ArrowLeft', Math.max(at - 1, 0)],
    ['Home', 0],
    ['End', names.length - 1],
  ]).get(key);
  const found = names[next ?? 0];
  if (found) {
    event.preventDefault();
    found.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    show(found);
  }
}

/** Gives the focus to the next code that has types. */
export function types(): void {
  const list = all('pre:has([data-type])');
  const { activeElement: active } = document;
  const at = active instanceof HTMLElement ? list.indexOf(active) : -1;
  const next =
    at === -1 ? list.find((one) => one.getBoundingClientRect().bottom > 0) : list[at + 1];
  next?.focus({ preventScroll: true });
  next?.scrollIntoView({ block: 'nearest' });
}

/** Shows the type of the name that the pointer is on, or that was tapped. */
export function tips(): void {
  document.addEventListener('pointerover', ({ target, pointerType }) => {
    if (pointerType === 'touch' || !(target instanceof Element)) {
      return;
    }
    const name = target.closest<HTMLElement>('[data-type]');
    if (name) {
      show(name);
    } else if (!tip.contains(target)) {
      hide();
    }
  });
  // A tap does what the pointer does.
  document.addEventListener('click', ({ target }) => {
    const name = target instanceof Element ? target.closest<HTMLElement>('[data-type]') : undefined;
    if (name) {
      show(name);
    } else {
      hide();
    }
  });
  document.addEventListener('focusout', hide);
  document.addEventListener('scroll', hide, { passive: true });
}

import { setTimeout } from 'node:timers/promises';
import type { Locator } from 'playwright-core';
import { PageError } from '#src/error';
import { allows, rule } from '#src/hosts';
import { snapshot } from '#src/look';
import type { Spot } from '#src/look';
import type { Action, Target } from '#src/options';
import { find, labelof } from '#src/snapshot';

const cfg = { second: 1000, part: 0.8, wait: 0.5 } as const;

/**
 * Finds the element that an action names, and makes sure that it is still what
 * the model has seen and a person may have approved.
 *
 * @param spot - The tab.
 * @param target - The element.
 * @returns The element.
 */
export async function locate(spot: Spot, target: Target): Promise<Locator> {
  const { ref, element } = target;
  const now = find(await snapshot(spot), ref);
  if (now === undefined) {
    throw new PageError('changed', `There is no element ${ref} any more. Read the page again`);
  }
  if (now !== labelof(element)) {
    throw new PageError(
      'changed',
      `The element ${ref} is \`${now}\`, not \`${labelof(element)}\`. Read the page again if it has changed`,
    );
  }
  return spot.tab.page.getByRef(ref);
}

type Guarded = { readonly hosts: readonly string[]; readonly what: string };

// The frame counts and not the page, because the frame gets what is filled in.
async function entrust(spot: Spot, target: Target, { hosts, what }: Guarded): Promise<Locator> {
  const field = await locate(spot, target);
  const element = await field.elementHandle(spot.term);
  const frame = await element.ownerFrame();
  const url = URL.parse(frame?.url() ?? '');
  const rules = hosts.map((host) => rule(host));
  const safe = url?.protocol === 'https:' || (url && allows(spot.live.desk.hosts.internal, url));
  if (!url || safe !== true || !allows(rules, url)) {
    throw new PageError('blocked', `${what} is not meant for ${url?.host ?? 'this page'}`);
  }
  return field;
}

async function scroll({ tab }: Spot, { to }: Extract<Action, { type: 'scroll' }>): Promise<void> {
  const { page } = tab;
  await page.evaluate(
    ({ way, part }) => {
      const { innerHeight: height, scrollY: top, document } = globalThis.window;
      const end = document.documentElement.scrollHeight;
      const places = { top: 0, end, up: top - height * part, down: top + height * part };
      globalThis.window.scrollTo({ top: places[way] });
    },
    { way: to, part: cfg.part },
  );
}

async function pause(
  { tab, term }: Spot,
  { text, seconds = 1 }: Extract<Action, { type: 'wait' }>,
): Promise<void> {
  const { timeout, signal } = term;
  if (text === undefined) {
    await setTimeout(Math.min(seconds * cfg.second, timeout * cfg.wait), undefined, { signal });
    return;
  }
  try {
    const words = tab.page.getByText(text).first();
    await words.waitFor({ state: 'visible', timeout: timeout * cfg.wait, signal });
  } catch {
    signal.throwIfAborted();
    throw new PageError('failed', 'This text did not appear. Read the page to see what is there');
  }
}

async function press(spot: Spot, action: Extract<Action, { type: 'press' }>): Promise<void> {
  const { key, ref, element } = action;
  if (ref === undefined && element === undefined) {
    await spot.tab.page.keyboard.press(key);
    return;
  }
  if (ref === undefined || element === undefined) {
    throw new PageError('failed', 'Pass both `ref` and `element`, or none of them');
  }
  const field = await locate(spot, { ref, element });
  await field.press(key, spot.term);
}

async function fill(spot: Spot, action: Extract<Action, { type: 'secret' }>): Promise<void> {
  const { value, hosts } = action;
  const field = await entrust(spot, action, { hosts, what: 'This secret' });
  // Any other field would show it, to the model as well.
  const type = await field.getAttribute('type', spot.term);
  if (type?.toLowerCase() !== 'password') {
    throw new PageError('blocked', 'A secret can only go into a password field');
  }
  spot.live.mask.add(value);
  await field.fill(value, spot.term);
}

async function upload(spot: Spot, action: Extract<Action, { type: 'upload' }>): Promise<void> {
  const { name, media: mimeType, data, hosts } = action.file;
  const field = await entrust(spot, action, { hosts, what: 'This file' });
  await field.setInputFiles({ name, mimeType, buffer: Buffer.from(data) }, spot.term);
}

type Simple = Extract<Action, { type: 'click' | 'type' | 'choose' }>;

async function handle(spot: Spot, action: Simple): Promise<void> {
  const field = await locate(spot, action);
  if (action.type === 'click') {
    await field.click(spot.term);
  } else if (action.type === 'type') {
    await field.fill(action.text, spot.term);
  } else {
    await field.selectOption([...action.options], spot.term);
  }
}

/**
 * Does something with a page.
 *
 * @param spot - The tab.
 * @param action - What to do.
 */
export async function perform(spot: Spot, action: Action): Promise<void> {
  if (action.type === 'press') {
    await press(spot, action);
  } else if (action.type === 'scroll') {
    await scroll(spot, action);
  } else if (action.type === 'back') {
    await spot.tab.page.goBack({ waitUntil: 'domcontentloaded', ...spot.term });
  } else if (action.type === 'wait') {
    await pause(spot, action);
  } else if (action.type === 'secret') {
    await fill(spot, action);
  } else if (action.type === 'upload') {
    await upload(spot, action);
  } else {
    await handle(spot, action);
  }
}

/**
 * Whether an action is likely to send a form.
 *
 * @param spot - The tab.
 * @param action - What to do.
 * @returns False only if that is known.
 */
export async function sends(
  spot: Spot,
  action: Pick<Action, 'type'> & Partial<Target>,
): Promise<boolean> {
  const { type, ref, element } = action;
  if (type === 'press') {
    return true;
  }
  if (type !== 'click') {
    return false;
  }
  if (ref === undefined || element === undefined) {
    return true;
  }
  const field = await locate(spot, { ref, element });
  return field.evaluate(
    (node) => {
      const button = node.closest('button, input');
      return (
        button !== null &&
        'form' in button &&
        button.form !== null &&
        'type' in button &&
        (button.type === 'submit' || button.type === 'image')
      );
    },
    undefined,
    spot.term,
  );
}

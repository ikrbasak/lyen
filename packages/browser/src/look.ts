import { setTimeout } from 'node:timers/promises';
import type { Page } from 'playwright-core';
import { PageError } from '#src/error';
import { allows } from '#src/hosts';
import type { Live, Tab } from '#src/desk';
import type { Picture, View } from '#src/options';
import { blind, cut } from '#src/snapshot';

const cfg = {
  settle: 200,
  load: 5000,
  url: 2000,
  title: 300,
  quality: 70,
  picture: 5_000_000,
  files: 0.5,
} as const;

/** How long something may take. */
export type Term = { readonly timeout: number; readonly signal: AbortSignal };

/** One tab of a session, and how long there is for it. */
export type Spot = {
  readonly live: Live;
  readonly tab: Tab;
  readonly term: Term;
};

const web = /^https?:/u;

// A redirect can lead where no request may go. What is there must not reach the model.
async function police({ live, tab }: Spot): Promise<void> {
  const { pages } = live.desk.hosts;
  const bad = tab.page.frames().find((frame) => {
    const url = URL.parse(frame.url());
    return url !== null && web.test(url.protocol) && !allows(pages, url);
  });
  if (bad) {
    const host = URL.parse(bad.url())?.host;
    await tab.page.close();
    live.news();
    throw new PageError(
      'blocked',
      `The page led to ${host}, which is not allowed. Its tab was closed`,
    );
  }
}

// What is in the password fields, also what the browser or the page filled in.
async function passwords(page: Page, { timeout, signal }: Term): Promise<readonly string[]> {
  const lists = await Promise.all(
    page.frames().map(async (frame) => {
      const fields = frame.locator('input[type=password]');
      const all = await fields.all();
      return Promise.all(all.map(async (field) => field.inputValue({ timeout, signal })));
    }),
  );
  return lists.flat();
}

/**
 * Reads all of a page. The references in it are valid until the next reading.
 *
 * @param spot - The tab.
 * @returns The text, without secrets.
 */
export async function snapshot(spot: Spot): Promise<string> {
  const { live, tab, term } = spot;
  await police(spot);
  const hidden = await passwords(tab.page, term);
  const text = await tab.page.ariaSnapshot({ mode: 'ai', ...term });
  await police(spot);
  return live.mask.hide(blind(text, hidden));
}

/**
 * Waits a moment for what an action has caused.
 *
 * @param spot - The tab.
 */
export async function settle(spot: Spot): Promise<void> {
  const { live, tab, term } = spot;
  const { signal, timeout } = term;
  await setTimeout(cfg.settle, undefined, { signal });
  // Some pages never finish to load, and are still of use.
  await Promise.allSettled([
    tab.page.waitForLoadState('load', { timeout: Math.min(cfg.load, timeout), signal }),
  ]);
  await Promise.race([
    Promise.all(live.files),
    setTimeout(timeout * cfg.files, undefined, { signal, ref: false }),
  ]);
}

/**
 * Shows a page to a model.
 *
 * @param spot - The tab.
 * @param from - Where to begin, in letters.
 * @returns One part of the page.
 */
export async function view(spot: Spot, from = 0): Promise<View> {
  const { live, tab } = spot;
  const text = await snapshot(spot);
  const title = live.mask.hide(await tab.page.title());
  const part = cut(text, from, live.desk.limit.size);
  const notes = live.news();
  const others = [...live.tabs.values()].filter((one) => one !== tab).map(({ id }) => id);
  const all = others.length > 0 ? [...notes, `Other open tabs: ${others.join(', ')}`] : notes;
  return {
    page: tab.id,
    url: live.mask.hide(tab.page.url()).slice(0, cfg.url),
    title: title.slice(0, cfg.title).toWellFormed(),
    ...part,
    ...(all.length > 0 && { notes: all }),
  };
}

async function shoot(page: Page, term: Term): Promise<Buffer> {
  try {
    return await page.screenshot({ type: 'jpeg', quality: cfg.quality, scale: 'css', ...term });
  } catch {
    term.signal.throwIfAborted();
    throw new PageError(
      'failed',
      'This browser could not take a picture. Read the page as text instead',
    );
  }
}

/**
 * Takes a picture of what is visible.
 *
 * @param spot - The tab.
 * @returns The picture. Rejects if a secret can be read in it.
 */
export async function picture(spot: Spot): Promise<Picture> {
  const { live, tab, term } = spot;
  await police(spot);
  const [text, fields] = await Promise.all([
    tab.page.ariaSnapshot({ mode: 'ai', ...term }),
    passwords(tab.page, term),
  ]);
  // Password fields show dots.
  if (live.mask.count(text) > live.mask.count(fields.join('\n'))) {
    throw new PageError('blocked', 'A secret can be read on this page, so there is no picture');
  }
  const image = await shoot(tab.page, term);
  await police(spot);
  const data = image.toString('base64');
  if (data.length > cfg.picture) {
    throw new PageError('limit', 'The picture is too large');
  }
  return { page: tab.id, url: live.mask.hide(tab.page.url()).slice(0, cfg.url), data };
}

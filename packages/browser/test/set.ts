import { chromium } from 'playwright-core';
import type { Browser } from 'playwright-core';
import { createBrowser } from '#src/index';
import type { BrowserOptions, Pages, View } from '#src/index';
import { log } from '#test/log';
import type { Site } from '#test/site';

const about = { id: 'web', name: 'Web', description: 'Pages for tests', log };

// A Chromium of Playwright, without the profile of anyone.
export async function launch(): Promise<Browser> {
  return chromium.launch();
}

// Pages that may use the given sites, all of which are on this machine.
export function pagesof(
  browser: BrowserOptions['browser'],
  sites: readonly Site[],
  more: Partial<BrowserOptions> = {},
): Pages {
  const hosts = sites.map(({ host }) => host);
  return createBrowser({ ...about, browser, hosts, internal: hosts, ...more });
}

// The element of a page whose line has a text.
export function at({ text }: View, words: string): { ref: string; element: string } {
  const line =
    text.split('\n').find((part) => part.includes(words) && part.includes('[ref=')) ?? '';
  const ref = /\[ref=(?<ref>\w+)\]/u.exec(line)?.groups?.ref ?? 'none';
  return { ref, element: line.trim() };
}

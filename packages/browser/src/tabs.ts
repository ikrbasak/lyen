import type { Download, Page } from 'playwright-core';
import { calm } from '#src/desk';
import type { Live, Room, Tab } from '#src/desk';

const cfg = { bytes: 4 } as const;

function idof(url: string): string {
  const host = URL.parse(url)?.host ?? '';
  const mark = crypto.getRandomValues(new Uint8Array(cfg.bytes)).toHex();
  return `${host === '' ? 'blank' : host}#${mark}`;
}

async function save({ key, live }: Room, file: Download): Promise<void> {
  const { opts } = live.desk;
  const name = file.suggestedFilename().replaceAll(/[/\\\p{Cc}]/gu, '_');
  if (!opts.download) {
    await file.cancel();
    live.note(`The page tried to send a file, which is not allowed: ${JSON.stringify(name)}`);
    return;
  }
  const stream = await file.createReadStream();
  const told = await opts.download({ key, name, url: file.url(), stream });
  await file.delete();
  live.note(`Downloaded ${JSON.stringify(name)}: ${told}`);
}

async function forget({ files }: Live, work: Promise<void>): Promise<void> {
  await work;
  files.delete(work);
}

/**
 * Follows what a new tab shows.
 *
 * @param room - The session.
 * @param page - The tab.
 */
export function track(room: Room, page: Page): void {
  const { live } = room;
  const { tabs: most } = live.desk.limit;
  if (live.tabs.size >= most) {
    live.note(`A new tab was closed, because only ${most} can be open`);
    void calm(room, page.close(), 'A tab could not be closed');
    return;
  }
  const tab: Tab = { page, id: idof(page.url()), past: new Set(), moving: true };
  live.tabs.set(page, tab);
  page.on('request', (request) => {
    // The first request of a page has no frame yet.
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      tab.moving = true;
    }
  });
  page.on('framenavigated', (frame) => {
    // A page that only changes its address stays the same page.
    if (frame === page.mainFrame() && tab.moving) {
      tab.past.add(tab.id);
      Object.assign(tab, { id: idof(page.url()), moving: false });
    }
  });
  page.on('download', (file) => {
    const work = calm(room, save(room, file), 'A download failed');
    live.files.add(work);
    void calm(room, forget(live, work), 'A download failed');
  });
  page.on('crash', () => {
    live.tabs.delete(page);
    live.note(`The tab of ${tab.id} crashed`);
  });
  page.on('close', () => {
    live.tabs.delete(page);
  });
}

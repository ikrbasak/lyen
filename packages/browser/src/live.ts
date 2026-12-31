import type {
  Browser,
  BrowserContext,
  BrowserContextOptions,
  Dialog,
  Route,
} from 'playwright-core';
import { calm, notebook } from '#src/desk';
import type { Desk, Live, Room } from '#src/desk';
import { PageError } from '#src/error';
import { proof } from '#src/gate';
import { allows, locate } from '#src/hosts';
import type { Hosts } from '#src/hosts';
import { masked } from '#src/mask';
import type { Look } from '#src/options';
import { track } from '#src/tabs';

const cfg = { prove: 10_000 } as const;

function blocked(host: string): string {
  return `Blocked, because this host is not allowed: ${host}`;
}

async function near(hosts: Hosts, url: URL): Promise<boolean> {
  try {
    const places = await locate(url, hosts.internal);
    return places.length > 0;
  } catch {
    return false;
  }
}

function isdocument(route: Route): boolean {
  return ['document', 'iframe'].includes(route.request().resourceType());
}

// Each first request comes here. The gate sees the others, such as redirects.
async function check({ live }: Room, route: Route): Promise<void> {
  const { hosts, gate } = live.desk;
  const request = route.request();
  const url = URL.parse(request.url());
  const page = isdocument(route);
  const rules = page ? hosts.pages : [...hosts.pages, ...hosts.assets];
  const fine = url !== null && allows(rules, url);
  if (fine && (gate || (await near(hosts, url)))) {
    await route.continue();
    return;
  }
  // An aborted page stays as it is, so the model can go on with it.
  await route.abort('aborted');
  if (page) {
    live.note(blocked(url?.host ?? 'unknown'));
  }
}

async function answer({ key, live }: Room, dialog: Dialog): Promise<void> {
  const { opts } = live.desk;
  const [type, message] = [dialog.type(), dialog.message()];
  const url = dialog.page()?.url() ?? '';
  let choice: boolean | string = type === 'alert' || type === 'beforeunload';
  try {
    choice = opts.dialog ? await opts.dialog({ key, type, message, url }) : choice;
  } catch (error) {
    opts.log.warn({ browser: opts.id, err: error }, 'A dialog could not be answered');
    choice = false;
  }
  await (choice === false
    ? dialog.dismiss()
    : dialog.accept(typeof choice === 'string' ? choice : undefined));
  const said = choice === false ? 'answered with no' : 'confirmed';
  live.note(`The page showed a dialog (${type}), which was ${said}: ${JSON.stringify(message)}`);
}

// A browser that was started elsewhere may ignore the proxy, or not reach it. The address of this
// request exists nowhere else, so a browser that goes around the gate tells nobody anything.
async function prove(context: BrowserContext): Promise<void> {
  const page = await context.newPage();
  try {
    const reply = await page.goto(proof.url, { timeout: cfg.prove });
    const text = await reply?.text();
    if (text === proof.text) {
      return;
    }
  } catch {
    // It is the same as a wrong answer.
  } finally {
    await page.close();
  }
  throw new PageError(
    'failed',
    'This browser does not use the proxy that guards it. Set `remote` if it runs on another machine',
  );
}

// Playwright wants lists that it could change.
function settings({ storageState: saved, ...look }: Look): BrowserContextOptions {
  if (!saved) {
    return look;
  }
  const cookies = saved.cookies.map((cookie) => ({ ...cookie }));
  const origins = saved.origins.map(({ origin, localStorage }) => ({
    origin,
    localStorage: localStorage.map((item) => ({ ...item })),
  }));
  return { ...look, storageState: { cookies, origins } };
}

// These connect past any proxy.
const strip = `for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'WebTransport']) {
  delete globalThis[name];
}`;

// All that the pages of a session do comes past here.
async function guard(room: Room): Promise<void> {
  const { context, desk } = room.live;
  await context.addInitScript(strip);
  await context.route(
    () => true,
    async (route) => calm(room, check(room, route), 'A request could not be checked'),
  );
  const all = [...desk.hosts.pages, ...desk.hosts.assets];
  await context.routeWebSocket(
    (url) => !allows(all, new URL(url.href.replace(/^ws/u, 'http'))),
    async (socket) => socket.close(),
  );
  context.on('page', (page) => {
    track(room, page);
  });
  context.on('dialog', (dialog) => {
    void calm(room, answer(room, dialog), 'A dialog could not be answered');
  });
}

/**
 * Opens the pages of one session, with cookies of their own.
 *
 * @param desk - What all sessions share.
 * @param key - The key of the session.
 * @param browser - The browser.
 * @returns The session, without a tab.
 */
export async function begin(desk: Desk, key: string, browser: Browser): Promise<Live> {
  const { opts, gate, limit } = desk;
  const mask = masked();
  const { note, news } = notebook(mask);
  const refused = new Set<string>();
  const look = typeof opts.look === 'function' ? await opts.look(key) : opts.look;
  const visit = await gate?.admit({
    left: limit.bytes,
    refuse: (host, why) => {
      refused.add(host);
      note(why === 'host' ? blocked(host) : 'Blocked, because these pages have loaded too much');
    },
  });
  const context = await browser.newContext({
    ...(look && settings(look)),
    acceptDownloads: opts.download !== undefined,
    serviceWorkers: 'block',
    ...(visit && { proxy: visit.pass }),
  });
  const live: Live = {
    desk,
    context,
    tabs: new Map(),
    mask,
    note,
    news,
    refused,
    files: new Set(),
    close: async () => {
      visit?.leave();
      await context.close();
    },
  };
  try {
    if (gate) {
      await prove(context);
    }
    await guard({ key, live });
    return live;
  } catch (error) {
    await live.close();
    throw error;
  }
}

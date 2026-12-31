import { perform, sends } from '#src/act';
import { PageError } from '#src/error';
import { allows } from '#src/hosts';
import type { Hosts } from '#src/hosts';
import { gone } from '#src/line';
import type { Line } from '#src/line';
import type { Live, Tab } from '#src/desk';
import { picture, settle, view } from '#src/look';
import type { Spot, Term } from '#src/look';
import type { Action, Session, View } from '#src/options';

const cfg = { address: 8000 } as const;

function tabof(live: Live, id: string): Tab {
  const tabs = [...live.tabs.values()];
  const tab = tabs.find((one) => one.id === id);
  const next = tabs.find((one) => one.past.has(id));
  if (tab) {
    return tab;
  }
  throw next
    ? new PageError('changed', `The tab of ${id} now shows ${next.id}. Read that page first`)
    : new PageError('gone', gone);
}

function parsed(hosts: Hosts, text: string): URL {
  const url = text.length > cfg.address ? undefined : URL.parse(text);
  if (!url || url.username !== '' || url.password !== '') {
    throw new PageError('blocked', 'This is not an address that can be opened');
  }
  if (!allows(hosts.pages, url)) {
    throw new PageError('blocked', `This address is not allowed: ${url.protocol}//${url.host}`);
  }
  return url;
}

// Only the others change something that a second try would change again.
const harmless = new Set<Action['type']>(['scroll', 'wait']);

/** What a session needs of its browser. */
export type Host = {
  readonly hosts: Hosts;
  /** Returns the open pages of the key, or begins new ones if that is asked for. */
  readonly line: (fresh: boolean) => Line | undefined;
};

// The gate answers for a host that it refuses, or the browser shows an error of its own.
async function load({ live, tab, term }: Spot, url: URL): Promise<void> {
  const { page } = tab;
  live.refused.clear();
  const [res] = await Promise.allSettled([
    page.goto(url.href, { waitUntil: 'domcontentloaded', ...term }),
  ]);
  const failed = res.status === 'rejected';
  const { host = '' } = URL.parse(page.url()) ?? {};
  if (live.refused.has(host) || (failed && live.refused.size > 0)) {
    throw new PageError('blocked', live.news().join('. '));
  }
  if (failed) {
    throw res.reason;
  }
  if (res.value && !res.value.ok()) {
    live.note(`The server answered with status ${res.value.status()}`);
  }
}

async function enter({ live, term }: Omit<Spot, 'tab'>, url: URL, id?: string): Promise<View> {
  const { desk } = live;
  if (id === undefined && live.tabs.size >= desk.limit.tabs) {
    throw new PageError('limit', `Only ${desk.limit.tabs} tabs can be open. Close one first`);
  }
  const page = id === undefined ? await live.context.newPage() : tabof(live, id).page;
  const tab = live.tabs.get(page);
  if (!tab) {
    throw new PageError('gone', gone);
  }
  const spot = { live, tab, term };
  try {
    await load(spot, url);
    await settle(spot);
    return await view(spot);
  } catch (error) {
    // What a tab shows after an error is of no use.
    await page.close();
    throw error;
  }
}

/**
 * Makes the session of one key. It opens nothing until an address is opened.
 *
 * @param host - Its browser.
 * @param key - The key.
 * @returns The session.
 */
export function session(host: Host, key: string): Session {
  async function use<TData>(
    work: Parameters<Line['use']>[0] & ((live: Live, term: Term) => Promise<TData>),
    { fresh = false, ...task }: Parameters<Line['use']>[1] & { readonly fresh?: boolean } = {},
  ): Promise<TData> {
    const own = host.line(fresh);
    if (!own) {
      throw new PageError('gone', gone);
    }
    return own.use(work, task);
  }
  const res: Session = {
    key,
    open: async (text, { page, signal } = {}) => {
      const url = parsed(host.hosts, text);
      return use(async (live, term) => enter({ live, term }, url, page), {
        signal,
        fresh: page === undefined,
      });
    },
    read: async (page, { from, signal } = {}) =>
      use(async (live, term) => view({ live, tab: tabof(live, page), term }, from), {
        signal,
      }),
    act: async (page, action, { signal } = {}) =>
      use(
        async (live, term) => {
          const spot = { live, tab: tabof(live, page), term };
          await perform(spot, action);
          await settle(spot);
          if (!live.tabs.has(spot.tab.page)) {
            throw new PageError('gone', `It was done, and then the tab was closed. ${gone}`);
          }
          return view(spot);
        },
        { signal, risky: !harmless.has(action.type) },
      ),
    preview: async (page, action) => {
      try {
        return await use(async (live, term) => {
          const tab = tabof(live, page);
          const url = live.mask.hide(tab.page.url());
          try {
            return { url, sends: await sends({ live, tab, term }, action) };
          } catch {
            return { url, sends: true };
          }
        });
      } catch {
        return { sends: true };
      }
    },
    picture: async (page, { signal } = {}) =>
      use(async (live, term) => picture({ live, tab: tabof(live, page), term }), { signal }),
    tabs: async () =>
      use(async (live) =>
        Promise.all(
          [...live.tabs.values()].map(async ({ id, page }) => ({
            page: id,
            url: live.mask.hide(page.url()),
            title: live.mask.hide(await page.title()),
          })),
        ),
      ),
    close: async (page) => {
      await (page === undefined
        ? host.line(false)?.end()
        : use(async (live) => tabof(live, page).page.close()));
    },
  };
  return res;
}

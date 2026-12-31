import type { Browser } from 'playwright-core';
import { PageError } from '#src/error';
import { gate } from '#src/gate';
import type { Gate } from '#src/gate';
import { rule } from '#src/hosts';
import type { Hosts } from '#src/hosts';
import { line } from '#src/line';
import type { Line } from '#src/line';
import { begin } from '#src/live';
import type { Live } from '#src/desk';
import type { BrowserOptions, Limits, Pages } from '#src/options';
import { session } from '#src/session';

const defaults: Required<Limits> = {
  time: 30_000,
  idle: 300_000,
  sessions: 10,
  tabs: 5,
  size: 20_000,
  bytes: 200_000_000,
};

function hostsof({ hosts, assets = [], internal = [] }: BrowserOptions): Hosts {
  const inner = internal.map((host) => rule(host));
  if (inner.some(({ name }) => name === undefined)) {
    throw new Error('`internal` needs the name of each host, not "*"');
  }
  return {
    pages: hosts.map((host) => rule(host)),
    assets: assets.map((host) => rule(host)),
    internal: inner,
  };
}

// Its own types need those of the DOM, so the public ones describe less.
function isbrowser(value: object): value is Browser {
  return 'newContext' in value && 'version' in value && 'on' in value;
}

async function start(source: BrowserOptions['browser'], lost: () => void): Promise<Browser> {
  const again = typeof source === 'function';
  const browser = again ? await source() : source;
  if (!isbrowser(browser)) {
    throw new TypeError('This is not a browser of Playwright');
  }
  if (again) {
    browser.on('disconnected', lost);
  }
  return browser;
}

type Now = {
  browser?: Promise<Browser> | undefined;
  gate?: Promise<Gate> | undefined;
  closed: boolean;
};

/**
 * Lets agents use web pages through a browser of Playwright. Each key has pages,
 * cookies and logins of its own. Nothing starts before the first page is opened.
 *
 * Only the hosts that you list can be reached, and nothing in your own network
 * unless you allow it. Every connection goes through a proxy on this machine
 * that checks this, also for redirects, frames, sockets and new tabs.
 *
 * The pages live in this process. A run that goes on in another one learns that
 * its page is gone.
 *
 * @param opts - The browser, the allowed hosts and the limits.
 * @returns The pages, as a dependency for `browserTools`.
 *
 * @example
 * ```ts
 * const web = createBrowser({
 *   id: "web",
 *   name: "Web",
 *   description: "The website of our supplier",
 *   browser: () => chromium.launch(),
 *   hosts: ["supplier.example", "*.supplier.example"],
 *   log,
 * });
 * ```
 */
export function createBrowser(opts: BrowserOptions): Pages {
  const { id, name, description, browser: source, remote = false } = opts;
  const limit = { ...defaults, ...opts.limit };
  const hosts = hostsof(opts);
  const now: Now = { closed: false };
  const lines = new Map<string, Line>();

  async function ready(): Promise<Browser> {
    if (now.closed) {
      throw new PageError('gone', 'The browser was closed');
    }
    now.browser ??= start(source, () => {
      now.browser = undefined;
    });
    try {
      return await now.browser;
    } catch (error) {
      now.browser = undefined;
      opts.log.error({ browser: id, err: error }, 'The browser did not start');
      throw new PageError('failed', 'The browser did not start');
    }
  }
  async function create(key: string): Promise<Live> {
    const browser = await ready();
    now.gate ??= remote ? undefined : gate(hosts);
    return begin({ opts, hosts, limit, gate: await now.gate }, key, browser);
  }
  function add(key: string): Line {
    if (lines.size >= limit.sessions) {
      throw new PageError('limit', 'Too many sessions are open now. Try again later');
    }
    const mine = line({
      ...limit,
      create: async () => create(key),
      leave: () => {
        lines.delete(key);
      },
    });
    lines.set(key, mine);
    return mine;
  }
  const res: Pages = {
    id,
    name,
    description,
    within: (key) => {
      if (key === '') {
        throw new Error('A session needs a key, such as the id of a customer');
      }
      return session(
        { hosts, line: (fresh) => lines.get(key) ?? (fresh ? add(key) : undefined) },
        key,
      );
    },
    check: async () => {
      const browser = await ready();
      if (!browser.isConnected()) {
        throw new PageError('failed', 'The browser is not connected');
      }
    },
    close: async () => {
      now.closed = true;
      await Promise.all([...lines.values()].map(async (one) => one.end()));
      const [browser, door] = await Promise.all([now.browser, now.gate]);
      Object.assign(now, { browser: undefined, gate: undefined });
      await (typeof source === 'function' ? browser?.close() : undefined);
      await door?.close();
    },
    [Symbol.asyncDispose]: async () => res.close(),
  };
  return res;
}

import { describe, expect, test } from 'vitest';
import { createBrowser } from '#src/index';
import { log } from '#test/log';
import { at, launch, pagesof } from '#test/set';
import { redirect, serve } from '#test/site';
import type { Site } from '#test/site';

const about = { id: 'web', name: 'Web', description: 'Pages', log };

// A site that must never be reached.
async function enemy(): Promise<Site> {
  return serve(
    {
      '/': 'Internal data',
      '/x.js': (_req, res) => {
        res.writeHead(200, { 'content-type': 'text/javascript' });
        res.end('document.title = "loaded"');
      },
    },
    '127.0.0.1',
  );
}

describe('limits of pages', () => {
  test('refuse addresses that are not allowed, before anything is sent', async () => {
    await using browser = await launch();
    await using other = await enemy();
    await using site = await serve({ '/': 'Hi' });
    await using pages = pagesof(browser, [site]);
    const own = pages.within('ada');
    const bad = [
      other.url,
      'file:///etc/passwd',
      'chrome://version',
      ['javascript', 'alert(1)'].join(':'),
      'data:text/html,Hi',
      `http://user:pass@${site.host}/`,
      `http://${site.host}@${other.host}/`,
      'nothing',
    ];
    const results = await Promise.allSettled(bad.map(async (url) => own.open(url)));

    expect(results.map(({ status }) => status)).toStrictEqual(bad.map(() => 'rejected'));
    expect(results).toMatchObject(bad.map(() => ({ reason: { reason: 'blocked' } })));
    expect(other.hits).toStrictEqual([]);
  });

  test('hold for redirects, frames, scripts, sockets, forms and new tabs', async () => {
    await using browser = await launch();
    await using other = await enemy();
    const page = `
      <iframe src="/away"></iframe><iframe src="${other.url}/frame"></iframe>
      <script src="${other.url}/x.js"></script><script src="/script"></script>
      <img src="${other.url}/pixel"><img src="/picture">
      <script>
        fetch('${other.url}/fetch', { mode: 'no-cors' }).catch(() => {});
        fetch('/fetch', { mode: 'no-cors' }).catch(() => {});
        navigator.sendBeacon('${other.url}/beacon', 'x');
        new WebSocket('ws://${other.host}/socket');
        new Worker(URL.createObjectURL(new Blob(["fetch('${other.url}/worker').catch(() => {}); new WebSocket('ws://${other.host}/deep')"])));
      </script>
      <a href="${other.url}/tab" target="_blank">Tab</a>
      <a href="${other.url}/link">Link</a>
      <form action="${other.url}/form" method="post"><button>Send</button></form>`;
    await using site = await serve({
      '/': page,
      '/away': redirect(`${other.url}/`),
      '/script': redirect(`${other.url}/x.js`),
      '/picture': redirect(`${other.url}/pixel`),
      '/fetch': redirect(`${other.url}/fetch`),
    });
    await using pages = pagesof(browser, [site]);
    const own = pages.within('ada');

    await expect(own.open(`${site.url}/`)).rejects.toMatchObject({ reason: 'blocked' });

    await using plain = await serve({ '/': page.replace('<iframe src="/away"></iframe>', '') });
    await using rest = pagesof(browser, [plain]);
    const mine = rest.within('ada');
    const first = await mine.open(plain.url);

    for (const words of ['link "Tab"', 'link "Link"', 'button "Send"']) {
      const view = await mine.act(first.page, { type: 'click', ...at(first, words) });

      expect(view).toMatchObject({ page: first.page, url: `${plain.url}/` });
      expect(view.notes).toContain(`Blocked, because this host is not allowed: ${other.host}`);
    }

    expect(other.hits).toStrictEqual([]);
  });

  test('hold for an address that leads elsewhere, also through allowed ones', async () => {
    await using browser = await launch();
    await using other = await enemy();
    await using site = await serve({
      '/': redirect('/second'),
      '/second': redirect(`${other.url}/`),
      '/later': `<h1>Later</h1><script>location = '/second'</script>`,
    });
    await using pages = pagesof(browser, [site]);
    const own = pages.within('ada');

    await expect(own.open(site.url)).rejects.toMatchObject({
      reason: 'blocked',
    });
    await expect(own.open(`${site.url}/later`)).rejects.toMatchObject({ reason: 'blocked' });
    await expect(own.tabs()).resolves.toStrictEqual([]);
    expect(other.hits).toStrictEqual([]);
  });

  test('keep the own network closed, also for all hosts and by name', async () => {
    await using browser = await launch();
    await using site = await serve({ '/': 'Internal data' });
    const { port } = new URL(site.url);
    const hosts = [
      '*',
      `localhost:${port}`,
      `127.0.0.1:${port}`,
      `[::1]:${port}`,
      `0.0.0.0:${port}`,
    ];
    await using pages = createBrowser({ ...about, browser, hosts });
    const own = pages.within('ada');
    const names = ['localhost', '127.0.0.1', '0.0.0.0', '[::1]', '2130706433', '0x7f.1'].map(
      (name) => `http://${name}:${port}/`,
    );
    const all = [...names, 'http://169.254.169.254/', 'http://10.0.0.1/', 'http://[fd00::1]/'];
    const results = await Promise.allSettled(all.map(async (url) => own.open(url)));

    expect(results.map(({ status }) => status)).toStrictEqual(all.map(() => 'rejected'));
    expect(results).toMatchObject(all.map(() => ({ reason: { reason: 'blocked' } })));
    expect(site.hits).toStrictEqual([]);
  });

  test('let pages load parts from more hosts than they can lead to', async () => {
    await using browser = await launch();
    await using other = await enemy();
    await using site = await serve({
      '/': `<script src="${other.url}/x.js"></script><a href="${other.url}/">Go</a>`,
    });
    await using pages = pagesof(browser, [site], {
      assets: [other.host],
      internal: [site.host, other.host],
    });
    const own = pages.within('ada');
    const first = await own.open(site.url);
    await own.act(first.page, { type: 'click', ...at(first, 'link') });

    expect(first.title).toBe('loaded');
    expect(other.hits).toStrictEqual(['GET /x.js']);
  });

  test('end a page that loads too much', async () => {
    await using browser = await launch();
    await using site = await serve({
      '/': '<h1>Hi</h1><script src="/large"></script>',
      '/large': (_req, res) => {
        res.end(' '.repeat(3_000_000));
      },
      '/more': 'More',
    });
    await using pages = pagesof(browser, [site], { limit: { bytes: 1_000_000 } });
    const own = pages.within('ada');
    await own.open(site.url);

    await expect(own.open(`${site.url}/more`)).rejects.toMatchObject({
      reason: 'blocked',
      message: 'Blocked, because these pages have loaded too much',
    });
  });

  test('need names of hosts that make sense', async () => {
    await using browser = await launch();

    for (const host of ['https://a.example', 'a.example/path', 'a*b', '', '*.']) {
      expect(() => createBrowser({ ...about, browser, hosts: [host] })).toThrow('is not a host');
    }

    expect(() => createBrowser({ ...about, browser, hosts: ['*'], internal: ['*'] })).toThrow(
      '`internal`',
    );
  });
});

import { once } from 'node:events';
import { createServer } from 'node:net';
import { chromium } from 'playwright-core';
import type { Browser, BrowserContext, BrowserContextOptions } from 'playwright-core';
import { describe, expect, test, vi } from 'vitest';
import { at, launch, pagesof } from '#test/set';
import { redirect, serve } from '#test/site';

type Make = Browser['newContext'];

// Like a browser that does not know proxies.
async function around(make: Make, opts: BrowserContextOptions = {}): Promise<BrowserContext> {
  const { proxy: _own, ...rest } = opts;
  return make(rest);
}

async function free(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const own = server.address();
  server.close();
  await once(server, 'close');
  return typeof own === 'object' && own ? own.port : 0;
}

describe('a browser that was started elsewhere', () => {
  test('is used by its CDP address, behind the same gate, and left running', async () => {
    const port = await free();
    await using browser = await chromium.launch({ args: [`--remote-debugging-port=${port}`] });
    await using other = await serve({ '/': 'Internal data' }, '127.0.0.1');
    await using site = await serve({
      '/': '<button onclick="document.title = \'Pressed\'">Press</button>',
      '/away': redirect(`${other.url}/`),
    });
    const pages = pagesof(async () => chromium.connectOverCDP(`http://127.0.0.1:${port}`), [site]);
    const own = pages.within('ada');
    const first = await own.open(site.url);
    const after = await own.act(first.page, { type: 'click', ...at(first, 'button') });

    expect(after.title).toBe('Pressed');
    await expect(own.picture(after.page)).resolves.toHaveProperty('data');
    await expect(own.open(`${site.url}/away`)).rejects.toMatchObject({ reason: 'blocked' });
    expect(other.hits).toStrictEqual([]);

    await pages.close();

    expect([browser.isConnected()]).toStrictEqual([true]);
  });

  test('is refused if it goes around the gate, before a page is opened', async () => {
    await using browser = await launch();
    await using site = await serve({ '/': 'Hi' });
    const make: Make = browser.newContext.bind(browser);
    vi.spyOn(browser, 'newContext').mockImplementation(async (opts) => around(make, opts));
    await using pages = pagesof(browser, [site]);

    await expect(pages.within('ada').open(site.url)).rejects.toMatchObject({
      reason: 'failed',
      message: expect.stringContaining('Set `remote`') as unknown,
    });
    expect(site.hits).toStrictEqual([]);
    expect(browser.contexts()).toStrictEqual([]);
  });

  test('checks addresses without the gate if it is remote, but follows redirects', async () => {
    await using browser = await launch();
    await using other = await serve({ '/': 'Internal data' }, '127.0.0.1');
    await using site = await serve({
      '/': `<h1>Hi</h1><a href="${other.url}/">Go</a>`,
      '/away': redirect(`${other.url}/`),
    });
    await using pages = pagesof(browser, [site], { remote: true });
    const own = pages.within('ada');
    const first = await own.open(site.url);
    const after = await own.act(first.page, { type: 'click', ...at(first, 'link') });

    expect(after.notes).toStrictEqual([`Blocked, because this host is not allowed: ${other.host}`]);
    expect(other.hits).toStrictEqual([]);

    // What came back never reaches the model, but the request was sent.
    const away = own.open(`${site.url}/away`);

    await expect(away).rejects.toMatchObject({ reason: 'blocked' });
    await expect(away).rejects.not.toThrow('Internal data');
    expect(other.hits).toStrictEqual(['GET /']);
    await expect(own.tabs()).resolves.toHaveLength(1);
  });

  test('says so if it cannot take pictures, and all else goes on working', async () => {
    await using browser = await launch();
    await using site = await serve({
      '/': '<button onclick="document.title = \'Pressed\'">Press</button>',
    });
    const make: Make = browser.newContext.bind(browser);
    vi.spyOn(browser, 'newContext').mockImplementation(async (opts) => {
      const context = await make(opts);
      context.on('page', (page) => {
        vi.spyOn(page, 'screenshot').mockRejectedValue(new Error('Not supported'));
      });
      return context;
    });
    await using pages = pagesof(browser, [site]);
    const own = pages.within('ada');
    const first = await own.open(site.url);

    await expect(own.picture(first.page)).rejects.toMatchObject({
      reason: 'failed',
      message: 'This browser could not take a picture. Read the page as text instead',
    });
    await expect(
      own.act(first.page, { type: 'click', ...at(first, 'button') }),
    ).resolves.toMatchObject({ title: 'Pressed' });
  });
});

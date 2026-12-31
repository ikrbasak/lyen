import { setTimeout } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import type { Browser } from 'playwright-core';
import { describe, expect, test, vi } from 'vitest';
import { PageError, createBrowser } from '#src/index';
import { log } from '#test/log';
import { launch, pagesof } from '#test/set';
import { serve } from '#test/site';

const login = `<p></p><script>
  document.querySelector('p').textContent = document.cookie + (localStorage.user ?? ' nobody');
  document.cookie = 'user=ada'; localStorage.user = ' ada';
</script>`;

describe('sessions', () => {
  test('share no cookies, storage or pages', async () => {
    await using browser = await launch();
    await using site = await serve({ '/': login });
    await using pages = pagesof(browser, [site]);
    const [ada, bob] = [pages.within('ada'), pages.within('bob')];
    const first = await ada.open(site.url);
    const other = await bob.open(site.url);
    const again = await pages.within('ada').open(site.url);

    expect([first.text, other.text]).toMatchObject([
      expect.stringContaining('nobody'),
      expect.stringContaining('nobody'),
    ]);
    expect(again.text).toContain('user=ada ada');
    await expect(bob.read(first.page)).rejects.toMatchObject({ reason: 'gone' });
    await expect(bob.tabs()).resolves.toHaveLength(1);

    await ada.close();

    await expect(ada.read(first.page)).rejects.toMatchObject({ reason: 'gone' });
    await expect(ada.open(site.url)).resolves.toMatchObject({
      text: expect.stringContaining('nobody') as unknown,
    });
    await expect(bob.read(other.page)).resolves.toMatchObject({ page: other.page });
  });

  test('begin with the look and the login of their key', async () => {
    await using browser = await launch();
    await using site = await serve({ '/': login });
    const cookie = { domain: 'localhost', path: '/', expires: -1, secure: false } as const;
    await using pages = pagesof(browser, [site], {
      look: (key) => ({
        locale: 'de-DE',
        storageState: {
          cookies: [{ ...cookie, name: 'user', value: key, httpOnly: false, sameSite: 'Lax' }],
          origins: [],
        },
      }),
    });

    await expect(pages.within('bob').open(site.url)).resolves.toMatchObject({
      text: expect.stringContaining('user=bob') as unknown,
    });
  });

  test('end when nobody uses them, and there are only so many', async () => {
    await using browser = await launch();
    await using site = await serve({ '/': 'Hi' });
    await using pages = pagesof(browser, [site], { limit: { idle: 300, sessions: 1 } });
    const own = pages.within('ada');
    const { page } = await own.open(site.url);

    await expect(pages.within('bob').open(site.url)).rejects.toMatchObject({ reason: 'limit' });

    await setTimeout(800);

    await expect(own.read(page)).rejects.toMatchObject({
      name: 'PageError',
      reason: 'gone',
      message: expect.stringContaining('nobody used it') as unknown,
    });
    await expect(pages.within('bob').open(site.url)).resolves.toMatchObject({ title: '/' });
    expect(browser.contexts()).toHaveLength(1);
  });

  test('are gone if the browser ends, and a new browser is started for the next', async () => {
    await using site = await serve({ '/': 'Hi' });
    const all: Browser[] = [];
    const start = vi.fn<() => Promise<Browser>>(async () => {
      const browser = await chromium.launch();
      all.push(browser);
      return browser;
    });
    await using pages = pagesof(start, [site]);
    const own = pages.within('ada');
    const { page } = await own.open(site.url);
    await all[0]?.close();

    await expect(own.read(page)).rejects.toMatchObject({ reason: 'gone' });
    await expect(own.open(site.url)).resolves.toMatchObject({ title: '/' });

    await pages.close();

    expect(start).toHaveBeenCalledTimes(2);
    expect(all.map((browser) => browser.isConnected())).toStrictEqual([false, false]);
    await expect(own.open(site.url)).rejects.toMatchObject({ reason: 'gone' });
  });

  test('leave a browser open that the app has passed, with its own pages', async () => {
    await using browser = await launch();
    await using site = await serve({ '/': 'Hi' });
    const mine = await browser.newContext();
    const pages = pagesof(browser, [site]);
    await pages.check();
    await pages.within('ada').open(site.url);
    await pages.close();

    expect([browser.isConnected()]).toStrictEqual([true]);
    expect(browser.contexts()).toStrictEqual([mine]);
  });

  test('say when a browser does not start, and try again later', async () => {
    const start = vi
      .fn<() => Promise<Browser>>()
      .mockRejectedValueOnce(new Error('/secret/path is missing'))
      .mockImplementation(async () => chromium.launch());
    await using site = await serve({ '/': 'Hi' });
    await using pages = pagesof(start, [site]);

    await expect(pages.check()).rejects.toThrow(
      new PageError('failed', 'The browser did not start'),
    );
    await expect(pages.within('ada').open(site.url)).resolves.toMatchObject({ title: '/' });
  });

  test('need a key', async () => {
    await using browser = await launch();
    const about = { id: 'web', name: 'Web', description: 'Pages', log };
    const pages = createBrowser({ ...about, browser, hosts: ['*'] });

    expect(() => pages.within('')).toThrow('needs a key');
  });
});

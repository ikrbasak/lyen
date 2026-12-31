import { createStore, mockModel } from '@lyen/core';
import type { Store } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import type { BrowserToolsOptions } from '#src/index';
import { ada, buyer, on, password, results, use } from '#test/agent';
import type { Deps } from '#test/agent';
import { launch, pagesof } from '#test/set';
import { serve } from '#test/site';
import type { Site } from '#test/site';

type Rule = Extract<
  BrowserToolsOptions<Deps, 'web' | 'user'>['approve'],
  (...args: never) => unknown
>;

const careful: Rule = ({ sends }) => sends;

const shop = `<h1>Shop</h1>
  <form action="/buy" method="post">
    <label>Amount <input name="amount"></label>
    <label>Password <input name="pass" type="password"></label>
    <label>Size <select name="size"><option>Small</option><option>Large</option></select></label>
    <button>Pay</button>
  </form>`;

function visit(site: Site): { name: string; input: unknown }[] {
  return [{ name: 'visit', input: { url: `${site.url}/` } }];
}

async function copied(store: Store): Promise<Store> {
  const copy = createStore();
  const list = await store.list('');
  await Promise.all(list.map(async ({ key, value }) => copy.set(key, value)));
  await copy.clear('lease/');
  return copy;
}

describe('tools for a browser', () => {
  test('let an agent use a site, without ever seeing the password', async () => {
    await using browser = await launch();
    await using site = await serve({ '/': shop, '/buy': 'Thanks' });
    await using web = pagesof(browser, [site]);
    const model = mockModel([
      visit(site),
      use('type', 'Amount', { text: '3' }),
      use('choose', 'Size', { options: ['Large'] }),
      use('secret', 'Password', { name: 'shop' }),
      on('scroll', { to: 'end' }),
      on('wait', { seconds: 0 }),
      on('page'),
      on('picture'),
      use('click', 'button "Pay"'),
      [{ name: 'tabs', input: {} }],
      on('back'),
      on('leave'),
      'Done',
    ]);
    const app = buyer(model, web, { hosts: [site.host] });
    const res = await app.run('buyer', 'Buy 3', ada);
    const requests = JSON.stringify(model.requests);

    expect(site.sent).toStrictEqual(['amount=3&pass=open+sesame&size=Large']);
    expect(results(model, 9)).toMatchObject([
      { text: expect.stringContaining('Thanks') as unknown },
    ]);
    expect(results(model, 10)).toMatchObject([[{ url: `${site.url}/buy` }]]);
    expect(results(model, 12)).toStrictEqual(['Closed']);
    expect(requests).toMatch(/"media":"image\/jpeg","data":"\/9j\//u);
    expect(requests + JSON.stringify(res)).not.toContain(password);
  });

  test('ask a person first, who sees what will happen, and go on later', async () => {
    await using browser = await launch();
    await using site = await serve({ '/': shop, '/buy': 'Thanks' });
    await using web = pagesof(browser, [site]);
    const approve = vi.fn<Rule>(careful);
    const model = mockModel([
      visit(site),
      use('type', 'Amount', { text: '3' }),
      use('click', 'button "Pay"'),
      'Done',
    ]);
    const app = buyer(model, web, { approve });

    await expect(app.run('buyer', 'Buy 3', { ...ada, id: 'one' })).rejects.toMatchObject({
      question: { input: { element: expect.stringContaining('button "Pay"') as unknown } },
    });
    expect(site.sent).toStrictEqual([]);
    expect(approve.mock.calls.map(([wanted]) => wanted)).toMatchObject([
      { action: 'visit', url: `${site.url}/`, sends: false, deps: { user: 'ada' } },
      { action: 'type', url: `${site.url}/`, sends: false },
      { action: 'click', url: `${site.url}/`, sends: true },
    ]);

    await app.resume('buyer', 'one', true, ada);

    expect(site.sent).toStrictEqual(['amount=3&pass=&size=Small']);
  });

  test('ask as if it sends something when the page is gone, and say so after that', async () => {
    await using browser = await launch();
    await using site = await serve({ '/': shop, '/buy': 'Thanks' });
    const store = createStore();
    const model = mockModel([visit(site), use('click', 'button "Pay"'), use('type', 'x'), 'Done']);
    await using old = pagesof(browser, [site]);
    const first = buyer(model, old, { approve: careful, store });

    await expect(first.run('buyer', 'Buy', { ...ada, id: 'one' })).rejects.toThrow('waiting');

    // Another process has the run, but not the page.
    await using web = pagesof(browser, [site]);
    const next = mockModel([on('click', { ref: 'e1', element: 'button' }), 'Done']);
    const second = buyer(next, web, { approve: careful, store });

    await expect(second.resume('buyer', 'one', true, ada)).rejects.toThrow('waiting');
    expect(results(next, 0)).toStrictEqual([
      expect.stringContaining('Its logins and all that was typed are gone'),
    ]);
    expect(site.hits).toStrictEqual(['GET /']);
  });

  test('never repeat what was cut off by a crash', async () => {
    await using browser = await launch();
    const store = createStore();
    const disk = Promise.withResolvers<Store>();
    await using site = await serve({
      '/': shop,
      '/buy': (_req, res) => {
        res.end('Thanks');
        disk.resolve(copied(store));
      },
    });
    await using web = pagesof(browser, [site]);
    const model = mockModel([visit(site), use('click', 'button "Pay"'), 'Done']);
    await buyer(model, web, { store }).run('buyer', 'Buy', { ...ada, id: 'one' });
    const later = mockModel(['Done']);
    await buyer(later, web, { store: await disk.promise }).continue('buyer', 'one', ada);

    expect(results(later, 0)).toStrictEqual([
      expect.stringContaining('It may have been carried out or not'),
    ]);
    expect(site.hits.filter((hit) => hit === 'POST /buy')).toHaveLength(1);
  });

  test('tell a model what it did wrong', async () => {
    await using browser = await launch();
    await using site = await serve({ '/': shop });
    await using web = pagesof(browser, [site]);
    const model = mockModel([
      [
        { name: 'visit', input: { url: 'https://evil.example/' } },
        { name: 'visit', input: {} },
        { name: 'scroll', input: { page: 'a', to: 'left' } },
        { name: 'page', input: { page: 'a', from: -1 } },
        { name: 'choose', input: { page: 'a', ref: 'e1', element: 'a', options: 'b' } },
        { name: 'secret', input: { page: 'a', ref: 'e1', element: 'a', name: 'toString' } },
        { name: 'upload', input: { page: 'a', ref: 'e1', element: 'a', name: 'contract' } },
      ],
      'Done',
    ]);
    await buyer(model, web).run('buyer', 'Buy', ada);

    expect(results(model, 1)).toMatchObject([
      'This address is not allowed: https://evil.example',
      expect.stringContaining('`url` as string'),
      expect.stringContaining('`to` as string'),
      expect.stringContaining('`from` as integer'),
      expect.stringContaining('`options` as array'),
      expect.stringContaining('`name` as string'),
      expect.stringContaining('This page is not open'),
    ]);
    expect(JSON.stringify(model.requests[0]?.tools)).toContain('shop (Its password)');
    expect(site.hits).toStrictEqual([]);
  });
});

import { describe, expect, test, vi } from 'vitest';
import type { DownloadInfo } from '#src/index';
import { at, launch, pagesof } from '#test/set';
import { serve } from '#test/site';

const shop = `
  <h1>Shop</h1>
  <form action="/done" method="post">
    <label>Name <input name="name"></label>
    <label>Size <select name="size"><option>Small</option><option>Large</option></select></label>
    <label><input type="checkbox" name="gift"> Gift</label>
    <button>Order</button>
  </form>
  <a href="/other" target="_blank">Other</a>
  <iframe src="/frame" title="Inner"></iframe>`;
const more = `<button onclick="document.querySelector('p').textContent='Pressed'">Inside</button><p>Waiting</p>`;

describe('pages', () => {
  test('are read as text with references, filled in and sent', async () => {
    await using browser = await launch();
    await using site = await serve({ '/': shop, '/done': '<h1>Thanks</h1>', '/frame': more });
    await using pages = pagesof(browser, [site]);
    const own = pages.within('ada');
    const first = await own.open(site.url);

    expect(first).toMatchObject({ url: `${site.url}/`, title: '/' });
    expect(first.page).toMatch(/^localhost:\d+#[\da-f]{8}$/u);
    expect(first.text).toContain('heading "Shop"');

    const { page } = first;
    await own.act(page, { type: 'type', text: 'Ada', ...at(first, 'textbox "Name"') });
    await own.act(page, { type: 'choose', options: ['Large'], ...at(first, 'combobox "Size"') });
    await own.act(page, { type: 'click', ...at(first, 'checkbox "Gift"') });
    const last = await own.act(page, { type: 'click', ...at(first, 'button "Order"') });

    expect(site.sent).toStrictEqual(['name=Ada&size=Large&gift=on']);
    expect(last.text).toContain('Thanks');
    expect(last.page).not.toBe(page);

    const back = await own.act(last.page, { type: 'back' });

    expect(back.text).toContain('Shop');
  });

  test('can be used inside of frames, with keys, and while something loads', async () => {
    await using browser = await launch();
    const late = `<script>setTimeout(() => document.body.append('Late'), 400)</script>`;
    await using site = await serve({ '/': shop + late, '/frame': more });
    await using pages = pagesof(browser, [site]);
    const own = pages.within('ada');
    const first = await own.open(site.url);
    const inner = at(first, 'button "Inside"');
    const pressed = await own.act(first.page, { type: 'press', key: 'Enter', ...inner });

    expect(inner.ref).toMatch(/^f\d+e\d+$/u);
    expect(pressed.text).toContain('Pressed');

    const waited = await own.act(first.page, { type: 'wait', text: 'Late' });

    expect(waited.text).toContain('Late');
    await expect(own.act(first.page, { type: 'scroll', to: 'end' })).resolves.toMatchObject({
      page: first.page,
    });
  });

  test('come in parts if they are long', async () => {
    await using browser = await launch();
    const list = Array.from({ length: 200 }, (_item, count) => `<p>Line ${count}.</p>`).join('');
    await using site = await serve({ '/': list });
    await using pages = pagesof(browser, [site], { limit: { size: 2000 } });
    const own = pages.within('ada');
    const first = await own.open(site.url);
    const second = await own.read(first.page, { from: Number(first.next) });

    expect(first.text.length).toBeLessThanOrEqual(2000);
    expect(first.text).toMatch(/\n$/u);
    expect(first.text).not.toContain('Line 100.');
    expect(second.text).toMatch(/^\s*- paragraph/u);
    expect(second.next).toBeGreaterThan(Number(first.next));
  });

  test('open in new tabs, up to a limit', async () => {
    await using browser = await launch();
    await using site = await serve({ '/': shop, '/other': 'Other page', '/frame': more });
    await using pages = pagesof(browser, [site], { limit: { tabs: 2 } });
    const own = pages.within('ada');
    const first = await own.open(site.url);
    const link = { type: 'click', ...at(first, 'link "Other"') } as const;
    const after = await own.act(first.page, link);
    const tabs = await own.tabs();
    const other = tabs.find(({ url }) => url.endsWith('/other'));

    expect(tabs).toHaveLength(2);
    expect(after.notes).toStrictEqual([`Other open tabs: ${other?.page}`]);
    await expect(own.read(String(other?.page))).resolves.toMatchObject({ title: '/other' });
    await expect(own.act(first.page, link)).resolves.toMatchObject({
      notes: ['A new tab was closed, because only 2 can be open', expect.any(String)],
    });
    await expect(own.open(site.url)).rejects.toMatchObject({ reason: 'limit' });

    await own.close(other?.page);

    await expect(own.tabs()).resolves.toHaveLength(1);
  });

  test('can be seen in a picture', async () => {
    await using browser = await launch();
    await using site = await serve({ '/': '<h1>Hi</h1>' });
    await using pages = pagesof(browser, [site]);
    const own = pages.within('ada');
    const { page } = await own.open(site.url);
    const { data } = await own.picture(page);

    expect(data).toMatch(/^\/9j\//u);
  });

  test('may ask with a dialog, which is answered with no unless the app says otherwise', async () => {
    await using browser = await launch();
    const ask = `<button onclick="document.title = String(confirm('Delete?'))">Delete</button>`;
    await using site = await serve({ '/': ask });
    await using strict = pagesof(browser, [site]);
    await using open = pagesof(browser, [site], {
      dialog: ({ message }) => message === 'Delete?',
    });
    const results = await Promise.all(
      [strict, open].map(async (pages) => {
        const own = pages.within('ada');
        const first = await own.open(site.url);
        return own.act(first.page, { type: 'click', ...at(first, 'button') });
      }),
    );

    expect(results).toMatchObject([
      {
        title: 'false',
        notes: ['The page showed a dialog (confirm), which was answered with no: "Delete?"'],
      },
      { title: 'true', notes: [expect.stringContaining('confirmed')] },
    ]);
  });

  test('can send files only to an app that takes them', async () => {
    await using browser = await launch();
    const take = vi.fn<(file: DownloadInfo) => Promise<string>>(async ({ stream }) => {
      const parts = await Array.fromAsync(stream, String);
      return `Saved ${parts.join('')}`;
    });
    await using site = await serve({
      '/': '<a href="/report" download="a.txt">Report</a>',
      '/report': (_req, res) => {
        res.end('42');
      },
    });
    await using strict = pagesof(browser, [site]);
    await using open = pagesof(browser, [site], { download: take });
    const results = await Promise.all(
      [strict, open].map(async (pages) => {
        const own = pages.within('ada');
        const first = await own.open(site.url);
        return own.act(first.page, { type: 'click', ...at(first, 'link') });
      }),
    );

    expect(results).toMatchObject([
      { notes: ['The page tried to send a file, which is not allowed: "a.txt"'] },
      { notes: ['Downloaded "a.txt": Saved 42'] },
    ]);
    expect(take).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ key: 'ada', name: 'a.txt', url: `${site.url}/report` }),
    );
  });
});

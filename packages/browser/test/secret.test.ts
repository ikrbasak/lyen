import { describe, expect, test } from 'vitest';
import type { Action, Session } from '#src/index';
import { at, launch, pagesof } from '#test/set';
import { serve } from '#test/site';

const value = `p"a'ss w&rd\\1`;
// A page that does all it can to show what is in the field.
const leaky = `
  <form action="/in" method="post">
    <label>User <input name="user"></label>
    <label>Password <input name="pass" type="password"></label>
    <button>Log in</button>
  </form>
  <p>Nothing yet</p>
  <button onclick="show()">Show</button>
  <script>
    function show() {
      const { value } = document.querySelector('[type=password]');
      document.querySelector('p').textContent = 'It is ' + value;
      document.title = value;
      history.replaceState({}, '', '/?q=' + encodeURIComponent(value));
      alert(value);
    }
  </script>`;

async function why(work: Promise<unknown>): Promise<string> {
  try {
    return JSON.stringify(await work);
  } catch (error) {
    return `${String(error)} ${JSON.stringify(error)}`;
  }
}

function ways(text: string): readonly string[] {
  return [text, JSON.stringify(text).slice(1, -1), encodeURIComponent(text)];
}

async function all(own: Session, page: string): Promise<string> {
  const [view, tabs, picture] = [own.read(page), own.tabs(), own.picture(page)];
  return [await why(view), await why(tabs), await why(picture)].join('\n');
}

describe('secrets', () => {
  test('reach the site and never the model, even if the page shows them', async () => {
    await using browser = await launch();
    await using site = await serve({ '/': leaky, '/in': 'Welcome' });
    await using pages = pagesof(browser, [site]);
    const own = pages.within('ada');
    const first = await own.open(site.url);
    const secret = { type: 'secret', value, hosts: [site.host] } as const;
    const filled = await own.act(first.page, { ...secret, ...at(first, 'textbox "Password"') });

    expect(filled.text).toContain('[secret]');
    await expect(own.picture(first.page)).resolves.toHaveProperty('data');

    const shown = await own.act(first.page, { type: 'click', ...at(first, 'button "Show"') });
    const texts = [JSON.stringify([filled, shown]), await all(own, first.page)].join('\n');

    expect(shown).toMatchObject({ title: '[secret]', url: `${site.url}/?q=[secret]` });
    expect(texts).toContain('so there is no picture');
    expect(ways(value).filter((text) => texts.includes(text))).toStrictEqual([]);
    expect(texts).not.toMatch(/ss w|w&rd/u);

    await own.act(first.page, { type: 'click', ...at(first, 'button "Log in"') });

    expect(site.sent).toStrictEqual([new URLSearchParams({ user: '', pass: value }).toString()]);
  });

  test('go only to the hosts they belong to, and only into a password field', async () => {
    await using browser = await launch();
    await using inner = await serve({ '/': leaky }, '127.0.0.1');
    await using site = await serve({
      '/': leaky,
      '/outer': `<iframe src="${inner.url}"></iframe>`,
    });
    await using pages = pagesof(browser, [site, inner]);
    const own = pages.within('ada');
    const first = await own.open(site.url);
    const outer = await own.open(`${site.url}/outer`);
    const secret = { type: 'secret', value } as const;
    const tries: readonly (readonly [string, Action])[] = [
      [first.page, { ...secret, hosts: ['shop.example'], ...at(first, 'textbox "Password"') }],
      [first.page, { ...secret, hosts: [site.host], ...at(first, 'textbox "User"') }],
      [outer.page, { ...secret, hosts: [site.host], ...at(outer, 'textbox "Password"') }],
    ];
    const results = await Promise.allSettled(
      tries.map(async ([page, action]) => own.act(page, action)),
    );

    expect(at(outer, 'textbox "Password"').ref).toMatch(/^f/u);
    expect(results).toMatchObject([
      { reason: { reason: 'blocked' } },
      { reason: { reason: 'blocked', message: 'A secret can only go into a password field' } },
      { reason: { reason: 'blocked', message: `This secret is not meant for ${inner.host}` } },
    ]);
  });

  test('that were in a field before are hidden too', async () => {
    await using browser = await launch();
    await using site = await serve({
      '/': `<label>Password <input type="password" value="saved: 'one'"></label>`,
    });
    await using pages = pagesof(browser, [site]);
    const { text } = await pages.within('ada').open(site.url);

    expect(text).toContain('textbox "Password"');
    expect(text).toContain('[secret]');
    expect(text).not.toContain('saved');
  });

  test('and files are handed over only to the hosts that may have them', async () => {
    await using browser = await launch();
    await using site = await serve({
      '/': `<form action="/in" method="post" enctype="multipart/form-data">
        <label>File <input type="file" name="file"></label><button>Send</button></form>`,
      '/in': 'Got it',
    });
    await using pages = pagesof(browser, [site]);
    const own = pages.within('ada');
    const first = await own.open(site.url);
    const file = { name: 'a.txt', media: 'text/plain', data: new TextEncoder().encode('Hello') };
    const field = at(first, 'button "File"');

    await expect(
      own.act(first.page, { type: 'upload', file: { ...file, hosts: ['a.example'] }, ...field }),
    ).rejects.toMatchObject({ reason: 'blocked' });

    await own.act(first.page, { type: 'upload', file: { ...file, hosts: [site.host] }, ...field });
    await own.act(first.page, { type: 'click', ...at(first, 'button "Send"') });

    expect(site.sent.join('')).toMatch(/filename="a.txt"[\s\S]*Hello/u);
  });
});

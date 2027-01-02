import { describe, expect, onTestFinished, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import type { Action } from '#src/index';
import { at, launch, pagesof } from '#test/set';
import { serve } from '#test/site';

const count = `<button onclick="document.title = Number(document.title || 0) + 1">Add</button>`;

// From now on, a limit of `time` is over soon. All others stay as they are.
function hurry(time: number): MockInstance<typeof AbortSignal.timeout> {
  const usual = AbortSignal.timeout.bind(AbortSignal);
  const clock = vi.spyOn(AbortSignal, 'timeout');
  clock.mockImplementation((ms) => usual(ms === time ? 500 : ms));
  onTestFinished(() => {
    clock.mockRestore();
  });
  return clock;
}

describe('actions', () => {
  test('fail if the element is not the one that was seen', async () => {
    await using browser = await launch();
    await using site = await serve({
      '/': `<form action="/sent"><button>Cancel</button></form>
        <p onclick="document.querySelector('button').textContent = 'Pay'">Swap</p>`,
    });
    await using pages = pagesof(browser, [site]);
    const own = pages.within('ada');
    const first = await own.open(site.url);
    const button = at(first, 'button "Cancel"');
    const { page } = first;

    await expect(
      own.act(page, { type: 'click', ...button, element: 'button "Pay"' }),
    ).rejects.toMatchObject({
      reason: 'changed',
      message: expect.stringContaining('is `button "Cancel"`, not `button "Pay"`') as unknown,
    });

    await own.act(page, { type: 'click', ...at(first, 'Swap') });

    await expect(own.act(page, { type: 'click', ...button })).rejects.toMatchObject({
      reason: 'changed',
    });
    expect(site.hits).toStrictEqual(['GET /']);
  });

  test('fail if the tab shows another page by now', async () => {
    await using browser = await launch();
    await using site = await serve({
      '/': `${count}<script>setTimeout(() => { location = '/next'; }, 500)</script>`,
      '/next': count,
    });
    await using pages = pagesof(browser, [site]);
    const own = pages.within('ada');
    const first = await own.open(site.url);
    await own.act(first.page, { type: 'wait', seconds: 1 });

    await expect(own.act(first.page, { type: 'click', ...at(first, 'Add') })).rejects.toMatchObject(
      {
        reason: 'changed',
        message: expect.stringMatching(/now shows localhost:\d+#/u) as unknown,
      },
    );

    const [tab] = await own.tabs();

    expect(tab).toMatchObject({ url: `${site.url}/next`, title: '/next' });
  });

  test('are done one after the other', async () => {
    await using browser = await launch();
    await using site = await serve({ '/': `${count}<script>document.title = '0'</script>` });
    await using pages = pagesof(browser, [site]);
    const own = pages.within('ada');
    const first = await own.open(site.url);
    const click: Action = { type: 'click', ...at(first, 'Add') };
    const views = await Promise.all([1, 2, 3].map(async () => own.act(first.page, click)));

    expect(views.map(({ title }) => title)).toStrictEqual(['1', '2', '3']);
  });

  test('that take too long may have been done, and say so', async () => {
    await using browser = await launch();
    await using site = await serve({
      '/': `${count}<div style="position: fixed; inset: 0"></div>`,
      '/slow': vi.fn<() => void>(),
    });
    await using pages = pagesof(browser, [site], { limit: { time: 19_000 } });
    const own = pages.within('ada');
    const first = await own.open(site.url);
    // Only what must take too long gets little time, and not the first page on a slow machine.
    const clock = hurry(19_000);

    await expect(own.act(first.page, { type: 'click', ...at(first, 'Add') })).rejects.toMatchObject(
      {
        reason: 'unsure',
        message: expect.stringContaining('Read the page before you try again') as unknown,
      },
    );
    await expect(own.open(`${site.url}/slow`)).rejects.toMatchObject({ reason: 'failed' });
    expect(clock).toHaveBeenCalledWith(19_000);

    clock.mockRestore();

    await expect(own.read(first.page)).resolves.toMatchObject({ title: '/' });
  });

  test('can be aborted, and the next one still works', async () => {
    await using browser = await launch();
    await using site = await serve({ '/': 'Hi', '/slow': vi.fn<() => void>() });
    await using pages = pagesof(browser, [site]);
    const own = pages.within('ada');
    const first = await own.open(site.url);
    const signal = AbortSignal.timeout(300);
    const waiting = Promise.allSettled([
      own.open(`${site.url}/slow`, { signal }),
      own.read(first.page, { signal }),
    ]);
    const [slow, second] = await waiting;

    expect([slow, second]).toMatchObject([
      { reason: { name: 'TimeoutError' } },
      { reason: { name: 'TimeoutError' } },
    ]);
    await expect(own.read(first.page)).resolves.toMatchObject({ title: '/' });
  });

  test('say what the browser said, without its log', async () => {
    await using browser = await launch();
    await using site = await serve({ '/': '<select><option>A</option></select><p>Text</p>' });
    await using pages = pagesof(browser, [site], { limit: { time: 1500 } });
    const own = pages.within('ada');
    const first = await own.open(site.url);
    const results = await Promise.allSettled([
      own.act(first.page, { type: 'type', text: 'my words', ...at(first, 'Text') }),
      own.act(first.page, { type: 'press', key: 'Nothing' }),
      own.act(first.page, { type: 'wait', text: 'Never' }),
      own.act(first.page, { type: 'press', key: 'Enter', ref: 'e1' }),
      own.open(`${site.url}/missing`),
    ]);

    expect(results).toMatchObject([
      { reason: { reason: 'unsure' } },
      { reason: { reason: 'unsure', message: expect.stringContaining('Nothing') as unknown } },
      { reason: { reason: 'failed', message: expect.stringContaining('not appear') as unknown } },
      { reason: { reason: 'failed' } },
      { value: { notes: ['The server answered with status 404', expect.anything()] } },
    ]);
    expect(JSON.stringify(results.map(String))).not.toContain('my words');
  });
});

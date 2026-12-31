import { cpuUsage } from 'node:process';
import { split } from '@lyen/rag';
import { describe, expect, test } from 'vitest';
import { FileError, html } from '#src/index';

function read(source: string): string {
  return html(source).text;
}

const page = `<!doctype html><html><head><title> The
 Guide </title><style>p { color: red }</style><script>alert("<p>no</p>")</script></head>
<body><nav><ul><li><a href="/">Home</a></li></ul></nav>
<main><h1>Guide</h1><p>Welcome &amp; <b>hello</b>.<br>Bye.</p>
<h2>Install <small>now</small></h2>
<ul><li>First<ul><li>Inner</li></ul><li><p>Second</p><p>More</p></ul>
<ol><li>One<li>Two</ol>
<p>See <a href="https://a.test/x (1)"> the docs </a>.</p>
<pre><code>
# code
  <b>x</b> = 1
</code></pre>
<table><caption>Prices</caption><thead><tr><th>Name<th>Price</thead>
<tr><td>A | B<td><p>1</p><p>2</p></tr></table>
<blockquote><p>Wise</p></blockquote>
</main><div role="navigation">Menu</div><p hidden>Secret</p></body></html>`;

describe('reading HTML', () => {
  test('keeps headings, lists, links, tables, quotes and code', () => {
    expect(html(page)).toStrictEqual({
      title: 'The Guide',
      text: [
        '# Guide\n',
        'Welcome & hello.\nBye.\n',
        '## Install now\n',
        '- First\n  - Inner\n- Second\n  More\n\n1. One\n2. Two\n'.replace('\n\n1.', '\n1.'),
        'See [the docs](https://a.test/x%20%281%29) .\n',
        '```\n# code\n  x = 1\n```\n',
        'Prices\n',
        `${String.raw`| Name | Price |`}\n| --- | --- |\n${String.raw`| A \| B | 1 2 |`}\n`,
        '> Wise',
      ].join('\n'),
    });
  });

  test('split keeps the headings above each piece', () => {
    const pieces = split(read(page), { markdown: true });

    expect(pieces).toHaveLength(2);
    expect(pieces[1]).toMatch(/^Guide > Install now\n\n- First/u);
  });

  test.each([
    ['text is never a heading', '<p># no</p><p>a<br>## no</p>', '\\# no\n\na\n\\## no'],
    [
      'a block in a link',
      '<a href="/a"><h3>Title</h3><p>Text</p></a>',
      '### [Title](/a)\n\n[Text](/a)',
    ],
    ['a link that runs something', '<a href=" java\nscript:alert(1)">x</a>', 'x'],
    ['a link that holds data', '<a href="data:text/html,hi">x</a>', 'x'],
    ['a link within the page', '<a href="#top">x</a>', 'x'],
    ['an empty link', 'a<a href="/a"> </a>b', 'a b'],
    ['a picture', '<p>A<img src="a.png" alt="red cat">b<img></p>', 'A red cat b'],
    [
      'a table that is only a frame',
      '<table><tr><td><p>One</p></td></tr><tr><td>Two</table>',
      'One\n\nTwo',
    ],
    [
      'a table in a table',
      '<table><tr><td>a<td><table><tr><td>b<td>c</table><tr><td>d<td>e</table>',
      '| a | b c |\n| --- | --- |\n| d | e |',
    ],
    ['code with a fence', '<pre>```\nx\n```</pre>', '~~~\n```\nx\n```\n~~~'],
    ['an item without a list', '<li>a', '- a'],
    ['broken tags', '<p>a<div>b</span></p></b><i>c', 'a\n\nb\n\nc'],
    ['a cut tag', 'a<a href="', 'a'],
    ['characters that nobody sees', 'a\0\u{1}\u{D800}b', 'a\u{FFFD}b'],
    ['nothing', '', ''],
    ['only a script', '<script>while (true) {}</script>', ''],
  ])('%s', (_name, source, text) => {
    expect(read(source)).toBe(text);
  });

  test('a page that is too large or too deep is an error', () => {
    expect(() => html('<div>'.repeat(2_000_000))).toThrow(FileError);
    expect(() => html('<div>'.repeat(501))).toThrow('500 tags');
    expect(() => html('a'.repeat(10_000_001))).toThrow('10000000 characters');
  });

  test.each([
    ['deep lists', `${'<ul><li>'.repeat(240)}${'<li>x'.repeat(400_000)}`],
    ['closing tags of nothing', `${'<b>'.repeat(499)}${'</x>'.repeat(500_000)}`],
    ['open tables', `<table>${'<tr><td>x'.repeat(200_000)}`],
    ['open links', '<a href="/a">x'.repeat(150_000)],
    ['open links and blocks', '<a href="/a"><p>x</p><p>y</p></a>'.repeat(50_000)],
    ['spaces', `a${' \n'.repeat(1_000_000)}b`],
    ['spaces apart', `a${' <b> </b>'.repeat(200_000)}b`],
    ['signs', '<&#'.repeat(700_000)],
  ])('hostile HTML is read in a short time: %s', { timeout: 30_000 }, (_name, source) => {
    // The time of the processor, because a busy machine makes everything take longer.
    const before = cpuUsage();
    const { length } = read(source);
    const { user, system } = cpuUsage(before);

    expect(length).toBeLessThan(source.length * 6);
    expect((user + system) / 1000).toBeLessThan(3000);
  });
});

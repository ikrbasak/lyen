import { promisify } from 'node:util';
import { deflate } from 'node:zlib';
import { createKeywords } from '@lyen/core';
import { createSearch } from '@lyen/rag';
import { describe, expect, test } from 'vitest';
import { pdf } from '#src/index';
import { plain } from '#src/clean';
import { asian, lines, make, rows } from '#test/pdfs';

describe('reading a PDF', () => {
  test('gives the title and every page, with paragraphs', async () => {
    const file = make([lines('One line', 'and more.', '', '', 'Next part.'), '', lines('Last')], {
      title: 'Report',
    });

    await expect(pdf(file)).resolves.toStrictEqual({
      title: 'Report',
      pages: [
        { page: 1, text: 'One line\nand more.\n\nNext part.' },
        { page: 2, text: '' },
        { page: 3, text: 'Last' },
      ],
    });
    expect(file.length).toBeGreaterThan(0);
  });

  test('a hit names its page', async () => {
    const docs = createSearch({ keywords: createKeywords() });
    const { pages } = await pdf(make([lines('A saw'), lines('The drill AB-1234')]));
    await docs.add([{ id: 'tools', pages, data: { kind: 'pdf' } }]);

    await expect(docs.find('ab-1234')).resolves.toMatchObject([
      { doc: 'tools', page: 2, data: { kind: 'pdf' } },
    ]);
  });

  test('reads columns one after the other, also if they are drawn line by line', async () => {
    const left = [
      'The left side has words',
      'that go on in the next',
      'line of the same side',
      'until they end here.',
    ];
    const right = [
      'The right side is read',
      'only after the whole of',
      'the left one, as people',
      'do with a newspaper.',
    ];
    const draw = [
      rows([72], ['Title of the page']),
      rows([72, 320], ['', ''], ...left.map((text, at) => [text, ...right.slice(at, at + 1)])),
    ].join(' ');
    const { pages } = await pdf(make([draw]));

    expect(pages[0]?.text).toBe(['Title of the page', ...left, '', ...right].join('\n'));
  });

  test('keeps the rows of a table, with a tab between the cells', async () => {
    const table = [
      ['Tool', 'Price', 'What it is for'],
      ['Saw', '12.00', 'Cuts wood into smaller pieces of wood'],
      ['Drill', '80.50', 'Makes holes in walls and in wood'],
      ['Nail', '0.10', 'Holds two pieces of wood together'],
      ['Glue', '', 'Does the same but makes less noise'],
    ];
    const { pages } = await pdf(make([rows([72, 200, 300], ...table)]));

    expect(pages[0]?.text.split('\n')).toStrictEqual(
      table.map((cells) => cells.filter((cell) => cell !== '').join('\t')),
    );
  });

  test.each([
    ['Chinese', asian('UniGB-UCS2-H', 'GB1'), '4F60597D', '你好'],
    ['Japanese', asian('90ms-RKSJ-H', 'Japan1'), '93FA967B', '日本'],
    ['Korean', asian('KSCms-UHC-H', 'Korea1'), 'C7D1B1DB', '한글'],
  ])('reads %s with the tables of `pdfjs-dist`', async (_name, font, hex, text) => {
    const file = make([`BT /F1 12 Tf 72 700 Td <${hex}> Tj ET`], { font });

    await expect(pdf(file)).resolves.toMatchObject({ pages: [{ text }] });
  });

  test('finds a sign that a browser has written as a radical', () => {
    expect(plain('\u2F47\u672C')).toBe('日本');
  });

  test('reads many files at once, when threads are slow to start', async () => {
    const file = make(['BT /F1 12 Tf 72 700 Td (Hello) Tj ET']);
    const all = await Promise.all(Array.from({ length: 40 }, async () => pdf(file)));

    expect(new Set(all.map(({ pages }) => pages[0]?.text))).toStrictEqual(new Set(['Hello']));
  });

  test('a small file cannot take all the memory', async () => {
    const spaces = await promisify(deflate)(Buffer.alloc(300_000_000, ' '));
    const bomb = make([spaces.toString('latin1')], { packed: true });

    expect(bomb.length).toBeLessThan(1_000_000);
    await expect(pdf(bomb, { memory: 100 })).rejects.toMatchObject({
      reason: 'limit',
      message: 'The PDF took more than 100 MB of memory',
    });
  });

  test('a locked file needs its password', async () => {
    const file = make([lines('Secret')], { password: 'open' });

    await expect(pdf(file)).rejects.toMatchObject({ reason: 'locked', message: /needs/u });
    await expect(pdf(file, { password: 'no' })).rejects.toMatchObject({ reason: 'locked' });
    await expect(pdf(file, { password: 'open' })).resolves.toMatchObject({
      pages: [{ page: 1, text: 'Secret' }],
    });
  });

  test.each([
    ['nothing', Buffer.alloc(0), 'damaged'],
    ['another kind of file', Buffer.from('<html>'), 'damaged'],
    ['the start of a file', make([lines('a')]).subarray(0, 60), 'damaged'],
    ['pages that contain themselves', make([lines('a')], { kids: '2 0 R' }), 'damaged'],
    ['a scan', make(['0 0 9 9 re f', '']), 'empty'],
  ])('%s is a clear error', async (_name, file, reason) => {
    await expect(pdf(file)).rejects.toMatchObject({ name: 'FileError', reason });
  });

  test('stops when it takes too long, or when it is told to', async () => {
    const slow = make([`BT /F1 9 Tf ${'(a) Tj 1 0 Td '.repeat(400_000)} ET`]);
    const stop = new AbortController();
    const reading = pdf(slow, { signal: stop.signal });
    stop.abort(new Error('enough'));

    await expect(reading).rejects.toThrow('enough');
    await expect(pdf(slow, { signal: stop.signal })).rejects.toThrow('enough');
    await expect(pdf(slow, { timeout: 1 })).rejects.toMatchObject({ reason: 'limit' });
  });
});

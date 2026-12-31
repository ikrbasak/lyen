import { createKeywords } from '@lyen/core';
import { createSearch } from '@lyen/rag';
import { describe, expect, test } from 'vitest';
import { pdf } from '#src/index';
import { lines, make } from '#test/pdfs';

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

import { describe, expect, test } from 'vitest';
import { split } from '#src/index';

describe('cutting texts', () => {
  test('a short text stays whole, and an empty one is nothing', () => {
    expect(split('Hello there.')).toStrictEqual(['Hello there.']);
    expect(split(' \n ')).toStrictEqual([]);
  });

  test('cuts at the best place that fits', () => {
    const text = 'One two. Three four.\n\nFive six seven eight. Nine.';

    expect(split(text, { size: 24, overlap: 0 })).toStrictEqual([
      'One two. Three four.',
      'Five six seven eight.',
      'Nine.',
    ]);
    expect(split('abcdefgh', { size: 3, overlap: 0 })).toStrictEqual(['abc', 'def', 'gh']);
  });

  test('pieces repeat the end of the last one, and never get too long', () => {
    const words = Array.from({ length: 200 }, (_item, at) => `w${at}`);
    const pieces = split(words.join(' '), { size: 50, overlap: 12 });

    expect(Math.max(...pieces.map((piece) => piece.length))).toBeLessThanOrEqual(50);
    expect(pieces[1]?.split(' ')[0]).toBe(pieces[0]?.split(' ').at(-3));
    expect(new Set(pieces.join(' ').split(' '))).toStrictEqual(new Set(words));
  });

  test('markdown keeps its headings, and code is not a heading', () => {
    const text = [
      'Intro',
      '# Guide',
      '## Install',
      'Run it.',
      '```sh',
      '# not a heading',
      '```',
      '## Use',
      'Call it.',
      '# Other',
      'Bye.',
    ].join('\n');

    expect(split(text, { markdown: true })).toStrictEqual([
      'Intro',
      'Guide > Install\n\nRun it.\n```sh\n# not a heading\n```',
      'Guide > Use\n\nCall it.',
      'Other\n\nBye.',
    ]);
  });

  test('every piece of a long table begins with the names of its columns', () => {
    const head = '| Tool | Price |\n| --- | --- |\n';
    const rows = Array.from({ length: 9 }, (_row, at) => `| Tool ${at} | ${at} |`);
    const text = `# Prices\n\nIn euros.\n\n${head}${rows.join('\n')}\n\nThe end.`;
    const pieces = split(text, { markdown: true, size: 90, overlap: 10 });
    const tables = pieces.slice(1, -1);

    expect(pieces[0]).toBe('Prices\n\nIn euros.');
    expect(pieces.at(-1)).toBe('Prices\n\nThe end.');
    expect(tables.map((piece) => piece.startsWith(`Prices\n\n${head}| Tool`))).toStrictEqual([
      true,
      true,
      true,
    ]);
    expect(tables.flatMap((piece) => piece.split('\n').slice(4))).toStrictEqual(rows);
    expect(Math.max(...pieces.map((piece) => piece.length))).toBeLessThanOrEqual(100);
  });

  test('a table that fits stays with the text around it', () => {
    const text = 'Prices:\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\nThe end.';

    expect(split(text, { markdown: true })).toStrictEqual([text]);
  });

  test('a table in code, or with names that are too long to repeat, is cut as any text', () => {
    const table = '| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n| 5 | 6 |';
    const wide = table.replace('A', 'name '.repeat(9).trim());

    expect(split(`\`\`\`\n${table}\n\`\`\``, { markdown: true, size: 36 }).at(-1)).not.toContain(
      '| A |',
    );
    expect(split(wide, { markdown: true, size: 60 }).at(-1)).not.toContain('name');
  });

  test('an overlap that is too large throws', () => {
    expect(() => split('a', { size: 5, overlap: 5 })).toThrow('smaller');
  });
});

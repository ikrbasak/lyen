import { describe, expect, test } from 'vitest';
import { xlsx } from '#src/index';
import { book, row } from '#test/zips';

const styles = `<numFmts><numFmt numFmtId="164" formatCode="[$-409]d\\-mmm;@"/><numFmt numFmtId="165" formatCode="&quot;days&quot; 0.0"/><numFmt numFmtId="166" formatCode="yyyy-mm-dd hh:mm AM/PM"/></numFmts>
<cellStyleXfs><xf numFmtId="14"/></cellStyleXfs>
<cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="22"/><xf numFmtId="20"/><xf numFmtId="10"/><xf numFmtId="46"/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="166"/></cellXfs>`;

async function value(cell: string, props = ''): Promise<string | undefined> {
  const strings = '<si><r><t>Red </t></r><r><t>saw</t></r><rPh><t>no</t></rPh></si>';
  const file = await book([{ name: 'A', rows: `<row r="1">${cell}</row>` }], {
    strings,
    styles,
    props,
  });
  const { pages } = await xlsx(file);
  return pages[0]?.text.replace('# A\n\n', '');
}

describe('reading an Excel file', () => {
  test('gives every sheet with its name, and its rows as a table', async () => {
    const file = await book([
      { name: 'Prices &amp; more', rows: row(1, 'Tool', 'Price') + row(2, 'Saw', 12.5) },
      { name: 'Empty', rows: '' },
    ]);

    await expect(xlsx(file)).resolves.toStrictEqual({
      title: '',
      pages: [
        {
          page: 1,
          name: 'Prices & more',
          text: '# Prices & more\n\n| Tool | Price |\n| --- | --- |\n| Saw | 12.5 |',
        },
        { page: 2, name: 'Empty', text: '' },
      ],
    });
  });

  test('a hidden sheet is left out, and the others keep their numbers', async () => {
    const rows = row(1, 'a');
    const { pages } = await xlsx(
      await book([
        { name: 'A', rows, state: 'hidden' },
        { name: 'B', rows, state: 'veryHidden' },
        { name: 'C', rows },
      ]),
    );

    expect(pages).toStrictEqual([{ page: 3, name: 'C', text: '# C\n\na' }]);
  });

  test('an empty row ends a table, and a line above one is its text', async () => {
    const rows = [
      row(1, 'Report'),
      row(2, 'Tool', 'Price'),
      row(3, 'Saw', 1),
      row(5, 'City', 'People'),
      row(6, 'Ulm', 2),
    ].join('');
    const { pages } = await xlsx(await book([{ name: 'A', rows }]));

    expect(pages[0]?.text).toBe(
      '# A\n\nReport\n\n| Tool | Price |\n| --- | --- |\n| Saw | 1 |\n\n| City | People |\n| --- | --- |\n| Ulm | 2 |',
    );
  });

  test('cells far away and without an address make no empty columns', async () => {
    const rows =
      '<row r="1"><c r="B1"><v>1</v></c><c r="XFD1"><v>2</v></c></row><row><c r="B2"><v>3</v></c><c><v>4</v></c></row>';
    const { pages } = await xlsx(await book([{ name: 'A', rows }]));

    expect(pages[0]?.text).toBe('# A\n\n| 1 |  | 2 |\n| --- | --- | --- |\n| 3 | 4 |  |');
  });

  test.each([
    ['a shared text', '<c t="s"><v>0</v></c>', 'Red saw'],
    ['the text of a formula', '<c t="str"><f>A1&amp;"x"</f><v>ax</v></c>', 'ax'],
    ['true', '<c t="b"><v>1</v></c>', 'TRUE'],
    ['an error', '<c t="e"><v>#DIV/0!</v></c>', '#DIV/0!'],
    ['a sum that a computer rounds', '<c><v>0.30000000000000004</v></c>', '0.3'],
    ['a day', '<c s="1"><v>46387</v></c>', '2026-12-31'],
    ['a day before March 1900', '<c s="1"><v>59</v></c>', '1900-02-28'],
    ['a day and a time', '<c s="2"><v>46387.604166666664</v></c>', '2026-12-31 14:30'],
    ['a time', '<c s="3"><v>0.604166666666667</v></c>', '14:30'],
    ['a part', '<c s="4"><v>0.07</v></c>', '7%'],
    ['hours of more than a day', '<c s="5"><v>1.25</v></c>', '30:00'],
    ['a day in a format of its own', '<c s="6"><v>46387</v></c>', '2026-12-31'],
    ['a number with a word in its format', '<c s="7"><v>3</v></c>', '3'],
    ['a time with AM and PM', '<c s="8"><v>46387.5</v></c>', '2026-12-31 12:00'],
    ['a day that no calendar has', '<c s="1"><v>1e300</v></c>', '1e+300'],
    ['a day as text', '<c t="d"><v>2026-12-31</v></c>', '2026-12-31'],
    ['a text that looks like a heading', '<c t="str"><v># a</v></c>', String.raw`\# a`],
  ])('%s', async (_name, cell, text) => {
    await expect(value(cell)).resolves.toBe(text);
  });

  test('days are counted from 1904 if the file says so', async () => {
    await expect(value('<c s="1"><v>44925</v></c>', '<workbookPr date1904="1"/>')).resolves.toBe(
      '2026-12-31',
    );
  });
});

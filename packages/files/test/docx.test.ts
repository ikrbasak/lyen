import { createKeywords } from '@lyen/core';
import { createSearch, split } from '@lyen/rag';
import { describe, expect, test } from 'vitest';
import { docx } from '#src/index';
import { para, word } from '#test/zips';

async function read(...args: Parameters<typeof word>): Promise<string> {
  const { text } = await docx(await word(...args));
  return text;
}

const styles = `<w:styles>
<w:style w:type="paragraph" w:styleId="berschrift1"><w:name w:val="heading 1"/></w:style>
<w:style w:type="paragraph" w:styleId="Own"><w:name w:val="Own"/><w:basedOn w:val="berschrift2"/></w:style>
<w:style w:type="paragraph" w:styleId="berschrift2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Loop"><w:name w:val="Loop"/><w:basedOn w:val="Loop"/></w:style>
<w:style w:type="paragraph" w:styleId="Toc"><w:name w:val="toc 1"/></w:style>
<w:style w:type="paragraph" w:styleId="Dots"><w:name w:val="List Bullet"/><w:pPr><w:numPr><w:numId w:val="2"/></w:numPr></w:pPr></w:style>
</w:styles>`;

const numbering = `<w:numbering>
<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="3"/><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/></w:lvl></w:abstractNum>
<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`;

function style(name: string): string {
  return `<w:pStyle w:val="${name}"/>`;
}

function item(list: number, level = 0): string {
  return `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${list}"/></w:numPr>`;
}

function cell(text: string, props = ''): string {
  return `<w:tc><w:tcPr>${props}</w:tcPr>${para(text, item(2))}</w:tc>`;
}

describe('reading a Word file', () => {
  test('gives the title, and headings from the styles in any language', async () => {
    const body = [
      para('Guide', style('berschrift1')),
      para('Hello &amp; welcome.'),
      para('Install', style('Own')),
      para('Run it.', style('Loop')),
      para('Direct', '<w:outlineLvl w:val="2"/>'),
    ].join('');

    await expect(docx(await word(body, { styles, title: 'The guide' }))).resolves.toStrictEqual({
      title: 'The guide',
      text: '# Guide\n\nHello & welcome.\n\n## Install\n\nRun it.\n\n### Direct',
    });
  });

  test('a piece of a split text names the headings above it', async () => {
    const text = await read(
      para('Guide', style('berschrift1')) + para('Install', style('Own')) + para('Run it.'),
      { styles },
    );

    expect(split(text, { markdown: true })).toStrictEqual(['Guide > Install\n\nRun it.']);
  });

  test('lists keep their levels, and go on counting after a paragraph', async () => {
    const body = [
      para('Three', item(1)),
      para('a', item(1, 1)),
      para('b', item(1, 1)),
      para('Four', item(1)),
      para('Between'),
      para('Five', item(1)),
      para('a again', item(1, 1)),
      para('Dot', style('Dots')),
      para('No list', item(0)),
    ].join('');

    await expect(read(body, { styles, numbering })).resolves.toBe(
      '3. Three\n  1. a\n  2. b\n4. Four\n\nBetween\n\n5. Five\n  1. a again\n- Dot\n\nNo list',
    );
  });

  test('tables keep their columns, also when cells are merged', async () => {
    const body = `<w:tbl><w:tr>${cell('Name')}${cell('From')}${cell('To')}</w:tr>
      <w:tr>${cell('Both', '<w:gridSpan w:val="2"/>')}${cell('End')}</w:tr></w:tbl>${para('After')}`;

    await expect(read(body, { numbering })).resolves.toBe(
      '| Name | From | To |\n| --- | --- | --- |\n| Both |  | End |\n\nAfter',
    );
  });

  test('links and notes stay, and one to a file of the machine does not', async () => {
    const body = `<w:p><w:r><w:t xml:space="preserve">See </w:t></w:r><w:hyperlink r:id="web"><w:r><w:t>the</w:t></w:r><w:r><w:t xml:space="preserve"> docs</w:t></w:r></w:hyperlink><w:r><w:footnoteReference w:id="2"/></w:r></w:p>`;
    const footnotes = `<w:footnotes><w:footnote w:type="separator" w:id="0">${para('---')}</w:footnote><w:footnote w:id="2">${para('From 2026.')}</w:footnote></w:footnotes>`;

    await expect(read(body, { footnotes })).resolves.toBe(
      'See [the docs](https://a.test/x)[^2]\n\n[^2]: From 2026.',
    );
    await expect(read(body, { links: 'file:///etc/passwd' })).resolves.toBe('See the docs[^2]');
  });

  test.each([
    [
      'deleted text',
      '<w:p><w:del><w:r><w:t>x</w:t></w:r></w:del><w:ins><w:r><w:t>y</w:t></w:r></w:ins></w:p>',
      'y',
    ],
    [
      'moved text',
      '<w:p><w:moveFrom><w:r><w:t>x</w:t></w:r></w:moveFrom></w:p><w:p><w:moveTo><w:r><w:t>x</w:t></w:r></w:moveTo></w:p>',
      'x',
    ],
    [
      'hidden text',
      '<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>x</w:t></w:r><w:r><w:rPr><w:vanish w:val="0"/></w:rPr><w:t>y</w:t></w:r></w:p>',
      'y',
    ],
    [
      'the format before a change',
      para('a', '<w:pPrChange><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:pPrChange>'),
      'a',
    ],
    ['a list of contents', para('Guide 1', style('Toc')) + para('a'), 'a'],
    [
      'tabs and breaks',
      '<w:p><w:pPr><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t><w:br/><w:t>c</w:t><w:noBreakHyphen/><w:t>d</w:t></w:r></w:p>',
      'a b\nc-d',
    ],
    [
      'a text box that is there twice',
      `<w:p><w:pPr>${style('berschrift1')}</w:pPr><w:r><mc:AlternateContent><mc:Choice><w:txbxContent>${para('box')}</w:txbxContent></mc:Choice><mc:Fallback><w:txbxContent>${para('box')}</w:txbxContent></mc:Fallback></mc:AlternateContent></w:r><w:r><w:t>Top</w:t></w:r></w:p>`,
      'box\n\n# Top',
    ],
    [
      'a picture',
      '<w:p><w:r><w:drawing><wp:docPr id="1" name="Picture 1" descr="A red cat"/></w:drawing></w:r></w:p>',
      'A red cat',
    ],
    ['text that looks like a heading', para('# no'), String.raw`\# no`],
    [
      'names of elements that objects have',
      `<w:constructor/>${para('a', '<w:pStyle w:val="__proto__"/>')}`,
      'a',
    ],
  ])('%s', async (_name, body, text) => {
    await expect(read(body, { styles })).resolves.toBe(text);
  });

  test('can be searched', async () => {
    const docs = createSearch({ keywords: createKeywords() });
    const { title, text } = await docx(await word(para('The drill AB-1234'), { title: 'Tools' }));
    await docs.add([{ id: 'tools', text, data: { title } }]);

    await expect(docs.find('ab-1234')).resolves.toMatchObject([{ data: { title: 'Tools' } }]);
  });
});

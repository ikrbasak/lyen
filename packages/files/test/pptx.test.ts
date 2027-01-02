import { describe, expect, test } from 'vitest';
import { pptx } from '#src/index';
import { deck, line, shape } from '#test/zips';

async function read(tree: string): Promise<string | undefined> {
  const { pages } = await pptx(await deck([{ tree }]));
  return pages[0]?.text;
}

describe('reading a PowerPoint file', () => {
  test('gives every slide in order, with its title, points and notes', async () => {
    const file = await deck([
      {
        tree: shape('ctrTitle', line('Plan')) + shape('subTitle', line('For 2027')),
        notes: shape('sldNum', line('1')) + shape('body', line('Say hello.')),
      },
      {
        tree:
          shape('title', line('Steps')) +
          shape('body', line('First'), line('Inner', '<a:pPr lvl="1"/>'), line('Second')) +
          shape('ftr', line('Secret corp')),
      },
      { tree: '<p:pic/>' },
    ]);

    await expect(pptx(file)).resolves.toStrictEqual({
      title: '',
      pages: [
        { page: 1, text: '# Plan\n\nFor 2027\n\n## Notes\n\nSay hello.' },
        { page: 2, text: '# Steps\n\n- First\n  - Inner\n- Second' },
        { page: 3, text: '' },
      ],
    });
  });

  test('a hidden slide is left out, and the others keep their numbers', async () => {
    const slide = { tree: shape('', line('a')) };
    const { pages } = await pptx(await deck([{ ...slide, hidden: true }, slide]));

    expect(pages).toStrictEqual([{ page: 2, text: 'a' }]);
  });

  test.each([
    ['a text box', shape('', line('a'), line('b')), 'a\n\nb'],
    [
      'points in a text box',
      shape(
        '',
        line('a', '<a:pPr><a:buChar char="x"/></a:pPr>'),
        line('b', '<a:pPr><a:buAutoNum type="arabicPeriod"/></a:pPr>'),
      ),
      '- a\n1. b',
    ],
    ['a body without points', shape('body', line('a', '<a:pPr><a:buNone/></a:pPr>')), 'a'],
    [
      'a link',
      shape(
        '',
        '<a:p><a:r><a:rPr><a:hlinkClick r:id="web"/></a:rPr><a:t>docs</a:t></a:r><a:r><a:t>!</a:t></a:r></a:p>',
      ),
      '[docs](https://a.test/x)!',
    ],
    [
      'a line break',
      shape('title', '<a:p><a:r><a:t>a</a:t></a:r><a:br/><a:r><a:t>b</a:t></a:r></a:p>'),
      '# a b',
    ],
    [
      'a picture',
      '<p:pic><p:nvPicPr><p:cNvPr id="2" name="x" descr="A red cat"/></p:nvPicPr></p:pic>',
      'A red cat',
    ],
    [
      'a table',
      `<a:tbl><a:tr><a:tc gridSpan="2"><a:txBody>${line('A')}</a:txBody></a:tc><a:tc hMerge="1"><a:txBody/></a:tc></a:tr><a:tr><a:tc><a:txBody>${line('b')}</a:txBody></a:tc><a:tc><a:txBody>${line('c')}</a:txBody></a:tc></a:tr></a:tbl>`,
      '| A |  |\n| --- | --- |\n| b | c |',
    ],
  ])('%s', async (_name, tree, text) => {
    await expect(read(tree)).resolves.toBe(text);
  });
});

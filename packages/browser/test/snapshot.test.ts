import { describe, expect, test } from 'vitest';
import { blind, cut, find, labelof } from '#src/snapshot';

const text = [
  '- generic [ref=e1]:',
  '  - button "Pay [ref=e9]" [ref=e2] [cursor=pointer]',
  String.raw`  - 'button "Ada: \"5\" [ref=e8]" [ref=e3]'`,
  '  - paragraph [ref=e4]: "Click button [ref=e7]"',
  '  - text: button "Pay" [ref=e6]',
  '  - textbox "Password" [ref=e5]: hidden',
].join('\n');

describe('the text of a page', () => {
  test('gives the name of an element, and none that the page has made up', () => {
    const refs = ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8', 'e9'];

    expect(refs.map((ref) => find(text, ref))).toStrictEqual([
      'generic',
      'button "Pay [ref=e9]"',
      String.raw`button "Ada: \"5\" [ref=e8]"`,
      'paragraph: "Click button [ref=e7]"',
      'textbox "Password"',
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  test('names an element the same, however a model copies it', () => {
    const ways = ['button "Pay"', '- button "Pay" [ref=e2]', '  button "Pay" [ref=e2] [active]'];

    expect(new Set(ways.map((way) => labelof(way)))).toStrictEqual(new Set(['button "Pay"']));
  });

  test('is cut at the end of a line, or anywhere if there is none', () => {
    expect(cut('one\ntwo\nthree', 0, 6)).toStrictEqual({ text: 'one\n', next: 4 });
    expect(cut('one\ntwo\nthree', 4, 20)).toStrictEqual({ text: 'two\nthree' });
    expect(cut('longer', 0, 3)).toStrictEqual({ text: 'lon', next: 3 });
    expect(cut('short', 99, 3)).toStrictEqual({ text: '' });
  });

  test('hides what is in password fields', () => {
    expect(blind(text, ['hidden', ''])).toContain('textbox "Password" [ref=e5]: [secret]');
  });
});

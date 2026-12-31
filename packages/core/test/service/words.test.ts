import { describe, expect, test } from 'vitest';
import { words } from '#src/index';

describe('cutting a text into words', () => {
  test.each([
    ['Café AB-1234', ['cafe', 'ab', '1234']],
    ['node.js max_tokens 1.5', ['node', 'js', 'max', 'tokens', '1', '5']],
    ['Ünder ΆΛΦΑ', ['under', 'αλφα']],
    ['ﬁne Ⅻ ＡＢ', ['fine', 'xii', 'ab']],
    ['हिन्दी', ['हिन्दी']],
    ['ガラス 한국어', ['ガラス', '한국어']],
    ['東京で猫', ['東京', 'で', '猫']],
    ['👍 "\'*:()\0', []],
  ])('%s', (text, expected) => {
    expect(words(text)).toStrictEqual(expected);
  });

  test('a long word is cut, but never inside a character', () => {
    const [word = ''] = words('𝒳'.repeat(3) + '𐐨'.repeat(200));

    expect(word).toBe(`xxx${'𐐨'.repeat(97)}`);
  });
});

import { describe, expect, test } from 'vitest';
import { split } from '#src/split';

const limit = 40;

describe('splitting a text', () => {
  test('leaves a short one alone, and has nothing for an empty one', () => {
    expect(split('Hello', limit)).toStrictEqual(['Hello']);
    expect(split(' \n ', limit)).toStrictEqual([]);
  });

  test('cuts after a paragraph, a line or a word, and else anywhere', () => {
    expect(split('One two three four five.\n\nSix seven eight nine.', limit)).toStrictEqual([
      'One two three four five.',
      'Six seven eight nine.',
    ]);
    expect(split('a'.repeat(100), limit).join('')).toBe('a'.repeat(100));
  });

  test('closes a block of code, and opens it again', () => {
    const parts = split(`\`\`\`ts\n${'let a = 1;\n'.repeat(9)}\`\`\``, limit);

    expect(parts.length).toBeGreaterThan(3);
    expect(parts.filter((part) => !/^```ts\n[^`]*\n```$/u.test(part))).toStrictEqual([]);
  });

  test('never exceeds the limit or breaks an emoji, whatever the text is', () => {
    const texts = ['😀'.repeat(200), `${'`'.repeat(3)}x\n`.repeat(50), `a ${'\n'.repeat(300)}b`];
    const parts = texts.flatMap((text) => split(text, limit));

    expect(Math.max(...parts.map((part) => part.length))).toBeLessThanOrEqual(limit);
    expect(parts.filter((part) => !part.isWellFormed())).toStrictEqual([]);
  });

  test('gives the same first messages while a text grows', () => {
    const text = `Hi.\n${'word '.repeat(60)}`;
    const whole = split(text, limit);
    const half = split(text.slice(0, 200), limit);

    expect(half.slice(0, -1)).toStrictEqual(whole.slice(0, half.length - 1));
  });
});

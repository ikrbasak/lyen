import { describe, expect, test } from 'vitest';
import { format } from '#src/whatsapp/format';

describe('the signs of WhatsApp', () => {
  test.for([
    ['**bold** and __bold__', '*bold* and *bold*'],
    ['an *aside*', 'an _aside_'],
    ['~~gone~~', '~gone~'],
    ['## A **big** title ##', '*A big title*'],
    ['[docs](https://a.test "x")', 'docs (https://a.test)'],
    ['[https://a.test](https://a.test)', 'https://a.test'],
    ['![](https://a.test)', 'https://a.test'],
    ['2 * 3 * 4', '2 * 3 * 4'],
    ['* one\n* two', '* one\n* two'],
    ['`**x**` and **y**', '`**x**` and *y*'],
    ['```ts\nlet a = "**";\n```\n**b**', '```\nlet a = "**";\n```\n*b*'],
  ] as const)('%j', ([from, to]) => {
    expect(format(from)).toBe(to);
    expect(to.length).toBeLessThanOrEqual(from.length);
  });
});

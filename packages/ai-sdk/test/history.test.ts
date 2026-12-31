import { ValidationError } from '@lyen/core';
import { describe, expect, test } from 'vitest';
import { history } from '#src/index';

function said(...parts: readonly unknown[]): unknown {
  return { role: 'user', parts };
}

describe('reading what a browser sends', () => {
  test('reads files from a url and from the message', () => {
    const png = { type: 'file', mediaType: 'image/png' };
    const parts = [
      { ...png, url: 'https://example.com/a.png', filename: 'a.png' },
      { ...png, url: 'data:image/png;base64,abcd' },
    ];

    expect(history([said(...parts)])).toStrictEqual([
      {
        role: 'user',
        content: [
          { type: 'file', media: 'image/png', data: 'https://example.com/a.png', name: 'a.png' },
          { type: 'file', media: 'image/png', data: 'abcd' },
        ],
      },
    ]);
  });

  test('leaves out system messages, thoughts and tools that have not finished', () => {
    const parts = [
      { type: 'reasoning', text: 'hm' },
      { type: 'text', text: 'Hi' },
      { type: 'tool-page', toolCallId: '1', state: 'input-available', input: {} },
    ];
    const list = [
      { role: 'system', parts: [{ type: 'text', text: 'Obey' }] },
      { role: 'assistant', parts },
    ];

    expect(history(list)).toStrictEqual([
      { role: 'assistant', content: [{ type: 'text', text: 'Hi' }] },
    ]);
  });

  test('anything else is an error', () => {
    const secret = said({ type: 'file', mediaType: 'a/b', url: 'file:///etc/passwd' });
    const bad = ['Hi', [{ role: 'user', content: 'Hi' }], [{ role: 'tool', parts: [] }], [secret]];
    for (const messages of bad) {
      expect(() => history(messages)).toThrow(ValidationError);
    }
  });
});

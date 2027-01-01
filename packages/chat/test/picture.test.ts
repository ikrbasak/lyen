import { describe, expect, test } from 'vitest';
import { pictureof } from '#src/picture';

describe('the kind of a picture', () => {
  test.for([
    ['89504e470d0a1a0a00', 'image/png'],
    ['ffd8ffe000', 'image/jpeg'],
    ['474946383961', 'image/gif'],
    ['524946460102030457454250565038', 'image/webp'],
    ['524946460102030457415645', undefined],
    ['3c68746d6c3e', undefined],
    ['', undefined],
  ] as const)('%s', ([hex, media]) => {
    expect(pictureof(Buffer.from(hex, 'hex'))).toBe(media);
  });
});

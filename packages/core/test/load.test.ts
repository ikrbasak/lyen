import { describe, expect, test, vi } from 'vitest';

describe('loading the package', () => {
  test('makes nothing that takes long before it is needed', async () => {
    const made = vi.spyOn(Intl, 'Segmenter');
    const { words } = await import('#src/index');

    expect(made).not.toHaveBeenCalled();
    expect(words('東京都に住む').length).toBeGreaterThan(1);
    expect(made).toHaveBeenCalledTimes(1);
  });
});

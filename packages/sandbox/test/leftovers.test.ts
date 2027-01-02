import { describe, expect, test } from 'vitest';
import { leftovers } from '#test/leftovers';

describe('what test runs leave behind', () => {
  test('are only containers whose name and label are of a test run that is gone', () => {
    const all = [
      { name: 'lyen-test-1-a', mark: 'lyen-test-1' },
      { name: 'lyen-test-1-b-c', mark: 'lyen-test-1-b' },
      { name: 'lyen-test-2-a', mark: 'lyen-test-2' },
      { name: 'lyen-test-1-d', mark: '' },
      { name: 'lyen-test-1-e', mark: 'shop' },
      { name: 'lyen-test-1-f', mark: 'lyen-test-2' },
      { name: 'my-lyen-test-1-a', mark: 'lyen-test-1' },
      { name: 'c_redis', mark: '' },
      { name: 'c_postgres', mark: 'lyen-test-1' },
      { name: '', mark: '' },
    ];

    expect(leftovers(all, (owner) => owner === 2)).toStrictEqual([
      'lyen-test-1-a',
      'lyen-test-1-b-c',
    ]);
  });
});

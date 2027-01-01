import { describe, expect, test } from 'vitest';
import { leftovers } from '#src/leftovers';

describe('what test runs leave behind', () => {
  test('are only containers whose name and label are of a test run that is gone', () => {
    const all = [
      { name: 'lyen-test-1-a', marks: ['lyen-test-1', ''] },
      { name: 'lyen-test-1-b-c', marks: ['', 'lyen-test-1-b'] },
      { name: 'lyen-test-2-a', marks: ['lyen-test-2', ''] },
      { name: 'lyen-test-1-d', marks: ['', ''] },
      { name: 'lyen-test-1-e', marks: ['shop', ''] },
      { name: 'lyen-test-1-f', marks: ['lyen-test-2', ''] },
      { name: 'my-lyen-test-1-a', marks: ['lyen-test-1', ''] },
      { name: 'c_redis', marks: ['', ''] },
      { name: 'c_postgres', marks: ['lyen-test-1', 'lyen-test-1'] },
      { name: '', marks: [] },
    ];

    expect(leftovers(all, (owner) => owner === 2)).toStrictEqual([
      'lyen-test-1-a',
      'lyen-test-1-b-c',
    ]);
  });
});

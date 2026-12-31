import { describe, expectTypeOf, test } from 'vitest';
import { attach, isattached } from '#src/index';
import type { Attached, FileBlock, ResultBlock } from '#src/index';
import { kit, load } from '#test/long';

const { tool } = kit;
const file = { type: 'file', media: 'image/png', data: 'aGk=' } as const;

describe('types of files in results', () => {
  test('`show` gets the typed result and can add files', () => {
    tool({
      ...load,
      run: async () => ({ png: 'aGk=' }),
      show: ({ png }) => {
        expectTypeOf(png).toEqualTypeOf<string>();

        return attach('A photo', [{ ...file, data: png }]);
      },
    });
  });

  test('what comes back can be told apart from other data', () => {
    const seen: unknown = attach('A photo', [file]);

    expectTypeOf(isattached).guards.toEqualTypeOf<Attached>();
    expectTypeOf(isattached).toBeCallableWith(seen);
    expectTypeOf<Attached['files']>().toEqualTypeOf<readonly FileBlock[]>();
    expectTypeOf(attach('', [])).toEqualTypeOf<Attached>();
    expectTypeOf<ResultBlock['files']>().toEqualTypeOf<readonly FileBlock[] | undefined>();
  });

  test('a file needs its type and its data', () => {
    // @ts-expect-error media is missing
    expectTypeOf(attach('', [{ type: 'file', data: 'aGk=' }])).toEqualTypeOf<Attached>();
    // @ts-expect-error bytes must be written as base64
    expectTypeOf(attach('', [{ ...file, data: new Uint8Array() }])).toEqualTypeOf<Attached>();
  });
});

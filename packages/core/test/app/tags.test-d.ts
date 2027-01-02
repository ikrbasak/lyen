import { describe, expectTypeOf, test } from 'vitest';
import type { RunOptions, Tags } from '#src/index';

describe('types of tags', () => {
  test('labels are texts', () => {
    expectTypeOf<{ tags: { plan: string } }>().toExtend<RunOptions>();
    expectTypeOf<{ tags: { plan: number } }>().not.toExtend<RunOptions>();
    expectTypeOf<Tags>().toEqualTypeOf<Readonly<Record<string, string>>>();
  });
});

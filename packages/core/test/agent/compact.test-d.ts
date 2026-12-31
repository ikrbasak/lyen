import { describe, expectTypeOf, test } from 'vitest';
import { mockModel } from '#src/index';
import type { Compact } from '#src/index';
import { about, kit } from '#test/long';

const { agent } = kit;
const model = mockModel([]);

describe('compact types', () => {
  test('takes a limit', () => {
    expectTypeOf(agent({ ...about, model, compact: { tokens: 1 } })).toHaveProperty('run');
    expectTypeOf<{ tokens: number }>().toExtend<Compact>();
  });

  test('fails without a limit, or with one that is not a number', () => {
    // @ts-expect-error tokens is missing
    expectTypeOf(agent({ ...about, model, compact: {} })).toHaveProperty('run');
    // @ts-expect-error tokens is a number
    expectTypeOf(agent({ ...about, model, compact: { tokens: '1' } })).toHaveProperty('run');
  });
});
